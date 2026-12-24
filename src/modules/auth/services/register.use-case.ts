import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { RegisterDto } from '../dto/register.dto';
import {
  SignupRequestOtpDto,
  SignupVerifyOtpDto,
  type SignupVerificationChannel,
} from '../dto/signup-verification.dto';
import type { UserRepository } from '../../users/repositories/user.repository';
import type { RoleRepository } from '../../roles/repositories/role.repository';
import type { PasswordHasherPort } from './password-hasher.port';
import { User, type UserProfile } from '../../users/domains/user.entity';
import { PASSWORD_HASHER, ROLE_REPOSITORY, USER_REPOSITORY } from './identity.di-tokens';
import { LoginUseCase } from './login.use-case';
import { SignupVerificationService } from './signup-verification.service';
import { ConversationClient } from './conversation-client.service';

@Injectable()
export class RegisterUseCase {
  constructor(
    @Inject(USER_REPOSITORY)
    private readonly userRepository: UserRepository,
    @Inject(ROLE_REPOSITORY)
    private readonly roleRepository: RoleRepository,
    @Inject(PASSWORD_HASHER)
    private readonly passwordHasher: PasswordHasherPort,
    private readonly loginUseCase: LoginUseCase,
    private readonly signupVerificationService: SignupVerificationService,
    private readonly conversationClient: ConversationClient,
  ) {}

  requestSignupOtp(dto: SignupRequestOtpDto) {
    return this.signupVerificationService.requestOtp(dto);
  }

  verifySignupOtp(dto: SignupVerifyOtpDto) {
    return this.signupVerificationService.verify(dto);
  }

  /** Verify every supplied sign-up code and return the profile verification markers. */
  private async verifySuppliedCodes(
    payload: RegisterDto,
  ): Promise<Partial<UserProfile>> {
    const checks: Array<{
      channel: SignupVerificationChannel;
      code?: string;
    }> = [
      { channel: 'email', code: payload.emailVerificationCode },
      { channel: 'sms', code: payload.smsVerificationCode },
      { channel: 'whatsapp', code: payload.whatsappVerificationCode },
      { channel: 'telegram', code: payload.telegramVerificationCode },
    ];

    const profile: Partial<UserProfile> = {};
    const verifiedAt = new Date();
    for (const check of checks) {
      const code = check.code?.trim();
      if (!code) continue;
      await this.signupVerificationService.consume({
        channel: check.channel,
        email: payload.email,
        phone: payload.phone,
        code,
      });
      if (check.channel === 'email') {
        profile.emailVerifiedAt = verifiedAt;
        profile.emailVerificationCode = code;
      } else if (check.channel === 'sms') {
        profile.smsVerifiedAt = verifiedAt;
        profile.smsVerificationCode = code;
      } else if (check.channel === 'whatsapp') {
        profile.whatsappVerifiedAt = verifiedAt;
        profile.whatsappVerificationCode = code;
      } else {
        profile.telegramVerifiedAt = verifiedAt;
        profile.telegramVerificationCode = code;
      }
    }
    return profile;
  }

  async execute(payload: RegisterDto): Promise<any> {
    const existing = await this.userRepository.findByUsername(payload.username);
    if (existing) {
      throw new BadRequestException('Username already exists');
    }

    const defaultOrgId = 'df3b4afd-9955-4617-9a82-264cc73dd8b2';
    const roleCodes = ['website_user'];
    const roles = await this.roleRepository.listByCodes(roleCodes, defaultOrgId);
    if (roles.length !== roleCodes.length) {
      throw new BadRequestException('Website user role not configured');
    }

    const passwordHash = await this.passwordHasher.hash(payload.password);
    const verification = await this.verifySuppliedCodes(payload);
    const profile: UserProfile = {
      firstName: payload.firstName?.trim() || null,
      lastName: payload.lastName?.trim() || null,
      ...verification,
    };
    const user = new User(
      randomUUID(),
      defaultOrgId,
      null,
      payload.username,
      passwordHash,
      true,
      roleCodes,
      roles,
      payload.phone,
      payload.email,
      undefined,
      profile,
    );

    const created = await this.userRepository.create(user);

    // Provision the conversation participant for the new clinician. Best-effort:
    // chat identity provisioning must not fail account creation.
    await this.conversationClient.createParticipant({
      userId: created.id,
      externalId: created.id,
      firstName: profile.firstName ?? undefined,
      lastName: profile.lastName ?? undefined,
      email: created.email,
      phone: created.phone,
      metadata: { role: 'doctor' },
    });

    return this.loginUseCase.execute({ username: payload.username, password: payload.password });
  }
}
