import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthController } from './controllers/auth.controller';
import { LoginUseCase } from './services/login.use-case';
import { LoginSessionService } from './services/login-session.service';
import { LogoutAllUseCase } from './services/logout-all.use-case';
import { LogoutUseCase } from './services/logout.use-case';
import { RefreshTokenUseCase } from './services/refresh-token.use-case';
import { RegisterUseCase } from './services/register.use-case';
import { OnboardOrganisationService } from './services/onboard-organisation.service';
import { ShopperAuthService } from './services/shopper-auth.service';
import { WebsiteAuthService } from './services/website-auth.service';
import { WebsiteAccountService } from './services/website-account.service';
import { OAuthCodeExchangeService } from './services/oauth-code-exchange.service';
import { ConversationClient } from './services/conversation-client.service';
import { SignupVerificationService } from './services/signup-verification.service';
import { SignupVerificationOrmEntity } from './entities/signup-verification.orm-entity';
import { JwtTokenIssuerService } from './services/jwt-token-issuer.service';
import { Sha256PasswordHasherService } from './services/sha256-password-hasher.service';
import { ScryptPasswordHasherService } from './services/scrypt-password-hasher.service';
import { TypeormRefreshTokenRepository } from './repositories/typeorm-refresh-token.repository';
import { TypeormUserSessionRepository } from './repositories/typeorm-user-session.repository';
import { UserSessionOrmEntity } from './entities/user-session.orm-entity';
import { TypeormUserRepository } from '../users/repositories/typeorm-user.repository';
import { TypeormRoleRepository } from '../roles/repositories/typeorm-role.repository';
import { TypeormLocationRepository } from '../locations/repositories/typeorm-location.repository';
import { TypeormOrganizationRepository } from '../organizations/repositories/typeorm-organization.repository';
import { RefreshTokenOrmEntity } from './entities/refresh-token.orm-entity';
import { PhoneOtpOrmEntity } from './entities/phone-otp.orm-entity';
import { AuthActionTokenOrmEntity } from './entities/auth-action-token.orm-entity';
import { UserLoginEventOrmEntity } from './entities/user-login-event.orm-entity';
import { UserOrmEntity } from '../users/entities/user.orm-entity';
import { RoleOrmEntity } from '../roles/entities/role.orm-entity';
import { PermissionOrmEntity } from '../roles/entities/permission.orm-entity';
import { LocationOrmEntity } from '../locations/entities/location.orm-entity';
import { OrganizationOrmEntity } from '../organizations/entities/organization.orm-entity';
import { ProvisionModule } from '../provision/provision.module';
import {
  LOCATION_REPOSITORY,
  ORG_REPOSITORY,
  PASSWORD_HASHER,
  REFRESH_TOKEN_REPOSITORY,
  ROLE_REPOSITORY,
  TOKEN_HASHER,
  TOKEN_ISSUER,
  USER_REPOSITORY,
  USER_SESSION_REPOSITORY,
} from './services/identity.di-tokens';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';

@Module({
  imports: [
    JwtModule.register({}),
    ProvisionModule,
    TypeOrmModule.forFeature([
      RefreshTokenOrmEntity,
      PhoneOtpOrmEntity,
      SignupVerificationOrmEntity,
      AuthActionTokenOrmEntity,
      UserLoginEventOrmEntity,
      UserSessionOrmEntity,
      UserOrmEntity,
      RoleOrmEntity,
      PermissionOrmEntity,
      LocationOrmEntity,
      OrganizationOrmEntity,
    ]),
  ],
  controllers: [AuthController],
  providers: [
    LoginUseCase,
    RefreshTokenUseCase,
    RegisterUseCase,
    OnboardOrganisationService,
    ShopperAuthService,
    WebsiteAuthService,
    WebsiteAccountService,
    OAuthCodeExchangeService,
    ConversationClient,
    SignupVerificationService,
    LogoutUseCase,
    LogoutAllUseCase,
    JwtAuthGuard,
    RolesGuard,
    TypeormUserRepository,
    TypeormRoleRepository,
    TypeormLocationRepository,
    TypeormOrganizationRepository,
    TypeormRefreshTokenRepository,
    TypeormUserSessionRepository,
    LoginSessionService,
    { provide: USER_SESSION_REPOSITORY, useExisting: TypeormUserSessionRepository },
    { provide: USER_REPOSITORY, useExisting: TypeormUserRepository },
    { provide: ROLE_REPOSITORY, useExisting: TypeormRoleRepository },
    { provide: LOCATION_REPOSITORY, useExisting: TypeormLocationRepository },
    { provide: ORG_REPOSITORY, useExisting: TypeormOrganizationRepository },
    { provide: REFRESH_TOKEN_REPOSITORY, useExisting: TypeormRefreshTokenRepository },
    { provide: PASSWORD_HASHER, useClass: ScryptPasswordHasherService },
    { provide: TOKEN_HASHER, useClass: Sha256PasswordHasherService },
    { provide: TOKEN_ISSUER, useClass: JwtTokenIssuerService },
  ],
  exports: [
    JwtModule,
    JwtAuthGuard,
    RolesGuard,
    USER_REPOSITORY,
    ROLE_REPOSITORY,
    LOCATION_REPOSITORY,
    REFRESH_TOKEN_REPOSITORY,
    USER_SESSION_REPOSITORY,
    LoginSessionService,
    TOKEN_ISSUER,
    PASSWORD_HASHER,
    TOKEN_HASHER,
  ],
})
export class AuthModule {}
