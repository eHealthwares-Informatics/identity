import { BadRequestException, ConflictException, Inject, Injectable } from '@nestjs/common';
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
    const username = payload.username.trim();
    const email = payload.email?.trim().toLowerCase();
    const defaultOrgId = 'df3b4afd-9955-4617-9a82-264cc73dd8b2';

    const existingUsername = await this.userRepository.findByUsername(username);
    if (existingUsername) {
      throw new BadRequestException('Username already exists');
    }

    const existingEmail = email
      ? await this.userRepository.findByEmail(email, defaultOrgId)
      : null;
    const shadowToClaim =
      existingEmail && !existingEmail.isActive && !existingEmail.passwordHash
        ? existingEmail
        : null;
    if (existingEmail && !shadowToClaim) {
      throw new ConflictException('Email already registered. Please sign in instead.');
    }

    const roleCodes = ['website_user'];
    const roles = await this.roleRepository.listByCodes(roleCodes, defaultOrgId);
    if (roles.length !== roleCodes.length) {
      throw new BadRequestException('Website user role not configured');
    }

    const passwordHash = await this.passwordHasher.hash(payload.password);
    const verification = await this.verifySuppliedCodes(payload);
    const profile: UserProfile = {
      ...(shadowToClaim?.profile ?? {}),
      firstName: payload.firstName?.trim() || shadowToClaim?.profile.firstName || null,
      lastName: payload.lastName?.trim() || shadowToClaim?.profile.lastName || null,
      ...verification,
    };

    const user = shadowToClaim
      ? new User(
          shadowToClaim.id,
          shadowToClaim.organizationId ?? defaultOrgId,
          shadowToClaim.locationId,
          username,
          passwordHash,
          true,
          roleCodes,
          roles,
          payload.phone?.trim() || shadowToClaim.phone,
          email ?? shadowToClaim.email,
          shadowToClaim.loginTimeoutMinutes ?? null,
          profile,
        )
      : new User(
          randomUUID(),
          defaultOrgId,
          null,
          username,
          passwordHash,
          true,
          roleCodes,
          roles,
          payload.phone?.trim(),
          email,
          undefined,
          profile,
        );

    let created: User;
    try {
      created = shadowToClaim
        ? await this.userRepository.update(user)
        : await this.userRepository.create(user);
    } catch (error) {
      if ((error as { driverError?: { code?: string } })?.driverError?.code === '23505') {
        throw new ConflictException('Email or username already registered');
      }
      throw error;
    }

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

    return this.loginUseCase.execute({ username, password: payload.password });
  }
}
