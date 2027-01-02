import { BadRequestException, ConflictException, Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { RegisterDto } from '../dto/register.dto';
import {
  CheckSignupIdentityDto,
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
import {
  normalizePhone,
  normalizeUsername,
} from '../../registry/services/contact-normalizer';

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

  /** Strings to try when looking up an existing user by phone. */
  private phoneLookupValues(rawPhone?: string | null): string[] {
    const value = String(rawPhone ?? '').trim();
    if (!value) return [];
    const digits = value.replace(/\D/g, '');
    const normalized = normalizePhone(value);
    const local = digits.startsWith('234')
      ? `0${digits.slice(3)}`
      : digits.startsWith('0')
        ? digits
        : undefined;
    return Array.from(
      new Set([value, digits, normalized, local].filter((candidate): candidate is string => !!candidate)),
    );
  }

  /**
   * Derive the identity role for a clinician from their certifications.
   * Falls back to website_user when the profession cannot be determined (or
   * the professional role is not configured for the organisation).
   */
  private resolveSignupRoleCode(payload: RegisterDto): string | null {
    const profession = String(payload.clinicalProfession ?? '').trim().toLowerCase();
    if (profession === 'doctor') return 'doctor';
    if (profession === 'nurse') return 'nurse';
    if (profession === 'pharmacist') return 'pharmacist';
    if (profession === 'laboratory technician') return 'lis_technician';
    if (profession === 'dietician') return 'emr_clinician';

    const certificationText = (payload.certifications ?? [])
      .flatMap((certificate) => [
        certificate.qualification,
        certificate.name,
        certificate.type,
        certificate.customType,
        certificate.licenceNumber,
      ])
      .filter((value): value is string => typeof value === 'string' && value.trim() !== '')
      .join(' ');
    const text = `${payload.qualification ?? ''} ${certificationText}`
      .trim()
      .toLowerCase();
    if (!text) return null;
    if (/\bnurs|\bmidwif|\brn\b|\brm\b/.test(text)) return 'nurse';
    if (/pharm/.test(text)) return 'pharmacist';
    if (/laborator|\bmls\b|\bbmls\b|\bmlscn\b|biomedical scientist/.test(text)) {
      return 'lis_technician';
    }
    if (/diet/.test(text)) return 'emr_clinician';
    if (
      /\bmbbs\b|\bmbchb\b|\bmbbch\b|\bbds\b|\bmd\b|doctor|fwacp|fmcp|mrcp|mrcs|mrcgp|frcp|mmed|fcpsa|\bfcp\b|mgcp|medical degree/.test(
        text,
      )
    ) {
      return 'doctor';
    }
    return null;
  }

  private summarizeUser(user: User | null) {
    if (!user) return null;
    return {
      id: user.id,
      username: user.username,
      firstName: user.profile.firstName ?? null,
      lastName: user.profile.lastName ?? null,
      email: user.email ?? null,
      phone: user.phone ?? null,
      pictureUrl: user.profile.pictureUrl ?? null,
      isShadow: !user.isActive && !user.passwordHash,
    };
  }

  private async resolveSignupIdentity(
    email: string | null,
    phone: string | null,
    username: string | null,
    defaultOrgId: string,
  ) {
    const emailUser = email
      ? await this.userRepository.findByEmail(email, defaultOrgId)
      : null;
    let phoneUser: User | null = null;
    for (const candidate of this.phoneLookupValues(phone)) {
      phoneUser = await this.userRepository.findByPhone(candidate, defaultOrgId);
      if (phoneUser) break;
    }
    const normalizedUsername = normalizeUsername(username);
    const usernameUser = normalizedUsername
      ? await this.userRepository.findByUsername(normalizedUsername, defaultOrgId)
      : null;

    const unique = new Map<string, User>();
    for (const user of [emailUser, phoneUser, usernameUser]) {
      if (user) unique.set(user.id, user);
    }
    const matches = [...unique.values()];
    return {
      emailUser,
      phoneUser,
      usernameUser,
      matches,
      conflict: matches.length > 1,
      account: matches.length === 1 ? matches[0] : null,
    };
  }

  /** Availability + consistency check for the sign-up Identity tab. */
  async checkIdentity(payload: CheckSignupIdentityDto) {
    const email = payload.email?.trim().toLowerCase() || null;
    const phone = payload.phone?.trim() || null;
    const username = normalizeUsername(payload.username) ?? null;
    const defaultOrgId = 'df3b4afd-9955-4617-9a82-264cc73dd8b2';

    const resolved = await this.resolveSignupIdentity(
      email,
      phone,
      username,
      defaultOrgId,
    );
    const account = this.summarizeUser(resolved.account);
    const message = resolved.conflict
      ? 'These details match more than one account. Use the email, phone number and username that belong to the same account.'
      : account
        ? 'Existing account found. Its details were loaded so you can update them.'
        : null;

    return {
      canProceed: !resolved.conflict,
      conflict: resolved.conflict,
      account,
      fields: {
        email: {
          value: email,
          exists: !!resolved.emailUser,
          account: this.summarizeUser(resolved.emailUser),
        },
        phone: {
          value: phone,
          exists: !!resolved.phoneUser,
          account: this.summarizeUser(resolved.phoneUser),
        },
        username: {
          value: username,
          exists: !!resolved.usernameUser,
          account: this.summarizeUser(resolved.usernameUser),
        },
      },
      message,
    };
  }

  async execute(payload: RegisterDto): Promise<any> {
    const username = payload.username.trim();
    const email = payload.email?.trim().toLowerCase() || undefined;
    const rawPhone = payload.phone?.trim() || undefined;
    const defaultOrgId = 'df3b4afd-9955-4617-9a82-264cc73dd8b2';

    const resolved = await this.resolveSignupIdentity(
      email ?? null,
      rawPhone ?? null,
      normalizeUsername(username) ?? username,
      defaultOrgId,
    );

    if (resolved.conflict) {
      if (
        resolved.emailUser &&
        (resolved.emailUser.isActive || resolved.emailUser.passwordHash)
      ) {
        throw new ConflictException(
          'Email already registered. Please sign in instead.',
        );
      }
      if (
        resolved.phoneUser &&
        (resolved.phoneUser.isActive || resolved.phoneUser.passwordHash)
      ) {
        throw new ConflictException(
          'Phone number already registered. Please sign in instead.',
        );
      }
      if (
        resolved.usernameUser &&
        (resolved.usernameUser.isActive || resolved.usernameUser.passwordHash)
      ) {
        throw new ConflictException('Username already exists');
      }
      throw new ConflictException(
        'These details match more than one account. Please sign in instead.',
      );
    }

    const existingMatch = resolved.account;
    const isShadow = (user: User) => !user.isActive && !user.passwordHash;
    const shadowToClaim =
      existingMatch && isShadow(existingMatch) ? existingMatch : null;
    const activeExisting =
      existingMatch && !shadowToClaim ? existingMatch : null;

    if (activeExisting) {
      const passwordMatches = await this.passwordHasher
        .verify(payload.password, activeExisting.passwordHash)
        .catch(() => false);
      if (!passwordMatches) {
        throw new ConflictException(
          resolved.emailUser
            ? 'Email already registered. Please sign in instead.'
            : resolved.phoneUser
              ? 'Phone number already registered. Please sign in instead.'
              : 'Username already exists. Please sign in instead.',
        );
      }
    }

    const professionalRoleCode = this.resolveSignupRoleCode(payload);
    const professionalRoles = professionalRoleCode
      ? await this.roleRepository.listByCodes([professionalRoleCode], defaultOrgId)
      : [];
    const resolvedProfessionalRole =
      professionalRoleCode && professionalRoles.length === 1
        ? professionalRoleCode
        : null;
    let roleCodes = resolvedProfessionalRole
      ? [resolvedProfessionalRole]
      : ['website_user'];
    let roles = resolvedProfessionalRole
      ? professionalRoles
      : await this.roleRepository.listByCodes(roleCodes, defaultOrgId);
    if (roles.length !== roleCodes.length) {
      roleCodes = ['website_user'];
      roles = await this.roleRepository.listByCodes(roleCodes, defaultOrgId);
    }
    if (roles.length !== roleCodes.length) {
      throw new BadRequestException('Website user role not configured');
    }

    const baseExisting = shadowToClaim ?? activeExisting;
    const passwordHash = activeExisting
      ? activeExisting.passwordHash
      : await this.passwordHasher.hash(payload.password);
    const verification = await this.verifySuppliedCodes(payload);
    const pictureUrl =
      payload.pictureUrl !== undefined
        ? payload.pictureUrl.trim() || null
        : (baseExisting?.profile.pictureUrl ?? null);
    const profile: UserProfile = {
      ...(baseExisting?.profile ?? {}),
      firstName: payload.firstName?.trim() || baseExisting?.profile.firstName || null,
      lastName: payload.lastName?.trim() || baseExisting?.profile.lastName || null,
      pictureUrl,
      ...verification,
    };

    let assignedRoleCodes = activeExisting?.roleCodes?.length
      ? [...activeExisting.roleCodes]
      : roleCodes;
    if (
      activeExisting?.roleCodes?.length &&
      resolvedProfessionalRole &&
      !assignedRoleCodes.includes(resolvedProfessionalRole)
    ) {
      assignedRoleCodes.push(resolvedProfessionalRole);
    }
    const assignedRoles = activeExisting?.roleCodes?.length
      ? {
          roleCodes: assignedRoleCodes,
          roles:
            assignedRoleCodes.length === activeExisting.roleCodes.length
              ? activeExisting.roles
              : await this.roleRepository.listByCodes(assignedRoleCodes, defaultOrgId),
        }
      : { roleCodes: assignedRoleCodes, roles };

    const user = baseExisting
      ? new User(
          baseExisting.id,
          baseExisting.organizationId ?? defaultOrgId,
          baseExisting.locationId,
          username,
          passwordHash,
          true,
          assignedRoles.roleCodes,
          assignedRoles.roles,
          rawPhone || baseExisting.phone,
          email ?? baseExisting.email,
          baseExisting.loginTimeoutMinutes ?? null,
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
          rawPhone,
          email,
          undefined,
          profile,
        );

    let created: User;
    try {
      created = baseExisting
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
    const participantRole =
      resolvedProfessionalRole === 'doctor'
        ? 'doctor'
        : resolvedProfessionalRole === 'nurse'
          ? 'nurse'
          : resolvedProfessionalRole
            ? 'agent'
            : 'patient';
    await this.conversationClient.createParticipant({
      userId: created.id,
      externalId: created.id,
      firstName: profile.firstName ?? undefined,
      lastName: profile.lastName ?? undefined,
      email: created.email,
      phone: created.phone,
      metadata: {
        role: participantRole,
        ...(pictureUrl ? { pictureUrl } : {}),
      },
    });

    return this.loginUseCase.execute({ username, password: payload.password });
  }
}
