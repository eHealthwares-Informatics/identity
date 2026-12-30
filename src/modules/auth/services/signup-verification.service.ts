import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, MoreThan, Repository } from 'typeorm';
import { randomInt } from 'node:crypto';
import { SignupVerificationOrmEntity } from '../entities/signup-verification.orm-entity';
import {
  type SignupRequestOtpDto,
  type SignupVerificationChannel,
  type SignupVerifyOtpDto,
} from '../dto/signup-verification.dto';
import type { PasswordHasherPort } from './password-hasher.port';
import { PASSWORD_HASHER } from './identity.di-tokens';
import { ConversationClient } from './conversation-client.service';

const DEFAULT_ORG_ID = 'df3b4afd-9955-4617-9a82-264cc73dd8b2';
const SIGNUP_OTP_TTL_MINUTES = 10;
const MAX_REQUESTS_PER_HOUR = 10;
const MAX_VERIFY_ATTEMPTS = 5;
const SIGNUP_OTP_TEMPLATE_CODE = 'clinician_signup_verification';
const SIGNUP_OTP_CHANNEL_CODES: Record<SignupVerificationChannel, string> = {
  email: 'ZOHO_EHEALTHWARES_SMTP',
  sms: 'HEALTHSTACK_NBSMS',
  whatsapp: 'WHATSAPP_EHEALTHWARES',
  telegram: 'EHEALTHWARES_TELEGRAM_MYAIHA',
};

export type SignupVerificationTarget = {
  channel: SignupVerificationChannel;
  email?: string;
  phone?: string;
};

@Injectable()
export class SignupVerificationService {
  private readonly logger = new Logger(SignupVerificationService.name);

  constructor(
    @InjectRepository(SignupVerificationOrmEntity)
    private readonly repo: Repository<SignupVerificationOrmEntity>,
    @Inject(PASSWORD_HASHER)
    private readonly passwordHasher: PasswordHasherPort,
    private readonly configService: ConfigService,
    private readonly conversationClient: ConversationClient,
  ) {}

  private organizationId(): string {
    return this.configService.get<string>(
      'SHOPPER_DEFAULT_ORGANIZATION_ID',
      DEFAULT_ORG_ID,
    );
  }

  private channelCodeFor(channel: SignupVerificationChannel): string {
    const overrideKey = `SIGNUP_OTP_${channel.toUpperCase()}_CHANNEL_CODE`;
    return this.configService.get<string>(
      overrideKey,
      SIGNUP_OTP_CHANNEL_CODES[channel],
    );
  }

  private targetFor(
    channel: SignupVerificationChannel,
    email?: string | null,
    phone?: string | null,
  ): string {
    if (channel === 'email') {
      const value = String(email ?? '').trim().toLowerCase();
      if (!value) {
        throw new BadRequestException('Email address is required');
      }
      return value;
    }
    const value = String(phone ?? '').trim();
    if (!value) {
      throw new BadRequestException('Phone number is required');
    }
    return value;
  }

  /** Issue and dispatch a 6-digit sign-up verification code. */
  async requestOtp(
    dto: SignupRequestOtpDto,
  ): Promise<{ sent: boolean; channel: string; code?: string }> {
    const target = this.targetFor(dto.channel, dto.email, dto.phone);
    const since = new Date(Date.now() - 60 * 60 * 1000);
    const recent = await this.repo.count({
      where: {
        channel: dto.channel,
        target,
        createdAt: MoreThan(since),
      },
    });
    if (recent >= MAX_REQUESTS_PER_HOUR) {
      throw new BadRequestException(
        'Too many verification requests. Please try again later.',
      );
    }

    // Invalidate any outstanding codes for this channel + target.
    await this.repo.update(
      { channel: dto.channel, target, consumedAt: IsNull() },
      { consumedAt: new Date() },
    );

    const code = String(randomInt(100000, 1000000));
    const codeHash = await this.passwordHasher.hash(code);
    await this.repo.save(
      this.repo.create({
        organizationId: this.organizationId(),
        purpose: 'clinician_signup',
        channel: dto.channel,
        target,
        codeHash,
        expiresAt: new Date(
          Date.now() + SIGNUP_OTP_TTL_MINUTES * 60 * 1000,
        ),
        attempts: 0,
        consumedAt: null,
      }),
    );

    try {
      await this.conversationClient.sendNotification({
        templateCode: SIGNUP_OTP_TEMPLATE_CODE,
        channelCode: this.channelCodeFor(dto.channel),
        recipients:
          dto.channel === 'email' ? { email: target } : { phone: target },
        context: {
          name: dto.name?.trim() || 'there',
          code,
          ttl: SIGNUP_OTP_TTL_MINUTES,
          facilityName: 'MyAIha',
          dateGenerated: new Date().toISOString().slice(0, 10),
          channel: dto.channel,
        },
      });
    } catch (error) {
      const reason = (error as Error)?.message ?? String(error);
      this.logger.warn(
        `Could not dispatch sign-up verification code via ${dto.channel}: ${reason}`,
      );
      if (
        dto.channel === 'telegram' &&
        /Telegram chat id missing/i.test(reason)
      ) {
        throw new BadRequestException(
          'No Telegram chat is linked to this phone number. Open @myaiha_bot, send /phone and share this number, or change the phone number in your form to the one you shared on Telegram.',
        );
      }
      throw new BadRequestException(
        'Could not send verification code. Please try again.',
      );
    }

    // DEV ONLY: surface the code while delivery channels are not configured.
    // Disable via OTP_EXPOSE_CODE=false.
    const expose =
      this.configService.get<string>('OTP_EXPOSE_CODE', 'true') !== 'false';
    return {
      sent: true,
      channel: dto.channel,
      ...(expose ? { code } : {}),
    };
  }

  /** Validate a code without consuming it (used by the sign-up UI). */
  async verify(dto: SignupVerifyOtpDto): Promise<{ verified: boolean }> {
    await this.checkCode(dto, false);
    return { verified: true };
  }

  /** Validate and consume a code (used by registration). */
  async consume(dto: SignupVerifyOtpDto): Promise<void> {
    await this.checkCode(dto, true);
  }

  private async checkCode(
    dto: SignupVerifyOtpDto,
    consume: boolean,
  ): Promise<void> {
    const target = this.targetFor(dto.channel, dto.email, dto.phone);
    const code = String(dto.code ?? '').trim();
    const row = await this.repo.findOne({
      where: { channel: dto.channel, target, consumedAt: IsNull() },
      order: { createdAt: 'DESC' },
    });
    if (!row) {
      throw new BadRequestException(
        'No active verification code. Request a new one.',
      );
    }
    if (row.expiresAt.getTime() < Date.now()) {
      throw new BadRequestException(
        'Verification code expired. Request a new one.',
      );
    }
    if (row.attempts >= MAX_VERIFY_ATTEMPTS) {
      throw new BadRequestException(
        'Too many attempts. Request a new code.',
      );
    }

    const matches = await this.passwordHasher.verify(code, row.codeHash);
    if (!matches) {
      await this.repo.update({ id: row.id }, { attempts: row.attempts + 1 });
      throw new BadRequestException('Invalid verification code.');
    }

    if (consume) {
      await this.repo.update({ id: row.id }, { consumedAt: new Date() });
    }
  }
}
