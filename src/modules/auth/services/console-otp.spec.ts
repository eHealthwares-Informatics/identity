import { BadRequestException } from '@nestjs/common';
import { WebsiteAuthService } from './website-auth.service';
import type { UserRepository } from '../../users/repositories/user.repository';
import type { RoleRepository } from '../../roles/repositories/role.repository';
import type { PasswordHasherPort } from './password-hasher.port';
import type { TokenIssuerPort } from './token-issuer.port';
import type { RefreshTokenRepository } from '../repositories/refresh-token.repository';
import { User } from '../../users/domains/user.entity';

const TOKEN_PAIR = {
  accessToken: 'at',
  refreshToken: 'rt',
  accessTokenExpiresIn: 900,
  refreshTokenExpiresIn: 604800,
  refreshTokenJti: 'jti-1',
};

function makeUser(overrides: {
  roleCodes?: string[];
  phone?: string;
  isActive?: boolean;
  passwordHash?: string;
} = {}): User {
  return new User(
    'user-1',
    'org-1',
    null,
    'doctor1',
    overrides.passwordHash ?? 'hash',
    overrides.isActive ?? true,
    overrides.roleCodes ?? ['doctor', 'emr_clinician'],
    [{ permissionCodes: ['emr'] }],
    overrides.phone ?? '08030000001',
  );
}

type Harness = {
  service: WebsiteAuthService;
  userRepository: jest.Mocked<UserRepository>;
  otpRepo: {
    findOne: jest.Mock;
    update: jest.Mock;
    save: jest.Mock;
    create: jest.Mock;
    count: jest.Mock;
  };
  tokenIssuer: jest.Mocked<TokenIssuerPort>;
  passwordHasher: jest.Mocked<PasswordHasherPort>;
};

function buildHarness(): Harness {
  const config = new Map<string, string>();
  const configService = {
    get: (key: string, fallback?: string) => config.get(key) ?? fallback,
  };

  const userRepository: jest.Mocked<UserRepository> = {
    findByUsername: jest.fn(),
    findByPhone: jest.fn(),
    findByEmail: jest.fn(),
    findByOAuthProvider: jest.fn(),
    findById: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
    list: jest.fn(),
  };

  const roleRepository: jest.Mocked<RoleRepository> = {
    findByCode: jest.fn(),
    findById: jest.fn(),
    listByCodes: jest.fn().mockImplementation(async (codes: string[]) =>
      codes.map(() => ({ permissionCodes: [] } as never)),
    ),
    listAll: jest.fn(),
    list: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
    findLastCreated: jest.fn(),
  };

  const passwordHasher: jest.Mocked<PasswordHasherPort> = {
    verify: jest.fn(),
    hash: jest.fn().mockResolvedValue('hashed'),
    needsRehash: jest.fn().mockReturnValue(false),
  };

  const tokenHasher: jest.Mocked<PasswordHasherPort> = {
    verify: jest.fn(),
    hash: jest.fn().mockResolvedValue('hashed'),
    needsRehash: jest.fn().mockReturnValue(false),
  };

  const tokenIssuer: jest.Mocked<TokenIssuerPort> = {
    issuePair: jest.fn().mockResolvedValue(TOKEN_PAIR),
    verifyRefreshToken: jest.fn(),
    getPolicy: jest.fn(),
  };

  const refreshTokenRepository: jest.Mocked<RefreshTokenRepository> = {
    persist: jest.fn().mockResolvedValue(undefined),
    isValid: jest.fn(),
    revoke: jest.fn(),
    revokeAllForUser: jest.fn(),
  };

  const otpRepo = {
    findOne: jest.fn(),
    update: jest.fn(),
    save: jest.fn(),
    create: jest.fn((value) => value),
    count: jest.fn().mockResolvedValue(0),
  };

  const service = new WebsiteAuthService(
    otpRepo as never,
    userRepository,
    roleRepository,
    passwordHasher,
    tokenIssuer,
    refreshTokenRepository,
    tokenHasher,
    configService as never,
    { start: jest.fn() } as never,
  );

  return {
    service,
    userRepository,
    otpRepo,
    tokenIssuer,
    passwordHasher,
  };
}

describe('console phone OTP sign-in', () => {
  it('rejects a phone that has no staff account', async () => {
    const { service, userRepository } = buildHarness();
    userRepository.findByPhone.mockResolvedValue(null);

    await expect(service.requestConsoleOtp('08030000001')).rejects.toThrow(
      BadRequestException,
    );
  });

  it('refuses consumer-only accounts', async () => {
    const { service, userRepository } = buildHarness();
    userRepository.findByPhone.mockResolvedValue(
      makeUser({ roleCodes: ['mobile_shopper', 'patient'] }),
    );

    await expect(service.requestConsoleOtp('08030000001')).rejects.toThrow(
      /No staff account/,
    );
  });

  it('sends a code for an existing staff phone', async () => {
    const { service, userRepository, otpRepo } = buildHarness();
    userRepository.findByPhone.mockImplementation(async (phone) =>
      phone === '08030000001' ? makeUser() : null,
    );

    const result = await service.requestConsoleOtp('08030000001');

    expect(result.sent).toBe(true);
    expect(result.code).toMatch(/^\d{6}$/);
    expect(otpRepo.save).toHaveBeenCalled();
  });

  it('signs a doctor in with their own roles after OTP verification', async () => {
    const {
      service,
      userRepository,
      otpRepo,
      passwordHasher,
      tokenIssuer,
    } = buildHarness();
    const user = makeUser();
    userRepository.findByPhone.mockImplementation(async (phone) =>
      phone === '08030000001' ? user : null,
    );
    otpRepo.findOne.mockResolvedValue({
      id: 'otp-1',
      phone: '8030000001',
      codeHash: 'hashed',
      expiresAt: new Date(Date.now() + 60_000),
      attempts: 0,
      consumedAt: null,
    });
    passwordHasher.verify.mockResolvedValue(true);
    otpRepo.update.mockResolvedValue(undefined);

    const result = await service.verifyConsoleOtpAndSignIn(
      '8030000001',
      '123456',
    );

    expect(result.accessToken).toBe('at');
    expect(result.user?.sub).toBe('user-1');
    const claims = tokenIssuer.issuePair.mock.calls[0][0] as {
      roles: string[];
      username: string;
    };
    expect(claims.roles).toEqual(['doctor', 'emr_clinician']);
    expect(claims.username).toBe('doctor1');
  });

  it('activates a registry shadow person after the phone is proven', async () => {
    const { service, userRepository, otpRepo, passwordHasher } = buildHarness();
    const shadow = makeUser({ isActive: false, passwordHash: '' });
    userRepository.findByPhone.mockImplementation(async (phone) =>
      phone === '08030000001' ? shadow : null,
    );
    userRepository.update.mockImplementation(async (user: User) => user);
    otpRepo.findOne.mockResolvedValue({
      id: 'otp-1',
      phone: '8030000001',
      codeHash: 'hashed',
      expiresAt: new Date(Date.now() + 60_000),
      attempts: 0,
      consumedAt: null,
    });
    passwordHasher.verify.mockResolvedValue(true);
    otpRepo.update.mockResolvedValue(undefined);

    await service.verifyConsoleOtpAndSignIn('8030000001', '123456');

    expect(userRepository.update).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'user-1', isActive: true }),
    );
  });
});
