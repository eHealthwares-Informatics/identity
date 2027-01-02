import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  ForbiddenException,
  HttpStatus,
  Inject,
  Logger,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger';
import { AuthResponseDto } from '../dto/auth-response.dto';
import { UserLoginEventOrmEntity } from '../entities/user-login-event.orm-entity';
import { LoginDto } from '../dto/login.dto';
import { LogoutAllDto } from '../dto/logout-all.dto';
import { RefreshTokenDto } from '../dto/refresh-token.dto';
import { SessionListQueryDto, SessionResponseDto } from '../dto/session.dto';
import { RegisterDto } from '../dto/register.dto';
import {
  CheckSignupIdentityDto,
  SignupRequestOtpDto,
  SignupVerifyOtpDto,
} from '../dto/signup-verification.dto';
import { LoginUseCase } from '../services/login.use-case';
import { LogoutAllUseCase } from '../services/logout-all.use-case';
import { LogoutUseCase } from '../services/logout.use-case';
import { RefreshTokenUseCase } from '../services/refresh-token.use-case';
import { RegisterUseCase } from '../services/register.use-case';
import { LoginSessionService } from '../services/login-session.service';
import { OnboardOrganisationService } from '../services/onboard-organisation.service';
import { ShopperAuthService } from '../services/shopper-auth.service';
import { ShopperRequestOtpDto, ShopperVerifyOtpDto } from '../dto/shopper.dto';
import {
  WebsiteForgotPasswordDto,
  WebsiteOAuthDto,
  WebsiteRequestEmailVerificationDto,
  WebsiteRequestOtpDto,
  WebsiteResetPasswordDto,
  WebsiteVerifyEmailDto,
  WebsiteVerifyOtpDto,
} from '../dto/website-auth.dto';
import { WebsiteAuthService } from '../services/website-auth.service';
import { WebsiteAccountService } from '../services/website-account.service';
import { OnboardOrganisationDto } from '../dto/onboard-organisation.dto';
import { OAuthCodeExchangeDto } from '../dto/oauth-code-exchange.dto';
import { OAuthCodeExchangeService } from '../services/oauth-code-exchange.service';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { RequestUser } from '../../../common/decorators/current-user.decorator';
import { Public } from '../../../common/decorators/public.decorator';
import { getUserModules } from '../../roles/services/permission.data';
import { ModuleInfoDto } from '../../roles/dto/module-info.dto';
import { TOKEN_ISSUER } from '../services/identity.di-tokens';
import type { TokenIssuerPort, TokenPolicy } from '../services/token-issuer.port';

class MeResponse {
  @ApiProperty() id!: string;
  @ApiProperty() username!: string;
  /** "First Last", else the provider display name, else the username. */
  @ApiProperty({ example: 'Ada Lovelace' }) name!: string;
  @ApiPropertyOptional({ nullable: true }) firstName?: string | null;
  @ApiPropertyOptional({ nullable: true }) lastName?: string | null;
  @ApiPropertyOptional({ nullable: true }) displayName?: string | null;
  @ApiPropertyOptional({ nullable: true, example: '1990-04-18' })
  dateOfBirth?: string | null;
  @ApiPropertyOptional({ nullable: true }) gender?: string | null;
  @ApiPropertyOptional({ nullable: true }) pictureUrl?: string | null;
  @ApiProperty() roles!: string[];
  @ApiProperty() permissions!: string[];
  @ApiProperty() modules!: ModuleInfoDto[];
  /**
   * How the effective permissions were resolved:
   *  - 'org'  — permissions derive from the user's organisation-scoped roles
   *             (the only mode today; role_permissions is the single source).
   *  - 'user' — reserved for user-direct permission grants layered on top of
   *             the org roles (later phase — see the access-control plan).
   *
   * The UI enforcement ladder driven by these permissions (phased):
   *   ROLE (module hidden) -> MENU (menu group hidden)
   *   -> SUBMENU (menu item hidden) -> ACTIONS (buttons/links hidden).
   */
  @ApiProperty({ enum: ['org', 'user'], example: 'org' }) permissionMode!: 'org' | 'user';
}

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly loginUseCase: LoginUseCase,
    private readonly refreshTokenUseCase: RefreshTokenUseCase,
    private readonly registerUseCase: RegisterUseCase,
    private readonly onboardOrganisationService: OnboardOrganisationService,
    private readonly shopperAuthService: ShopperAuthService,
    private readonly websiteAuthService: WebsiteAuthService,
    private readonly websiteAccountService: WebsiteAccountService,
    private readonly logoutUseCase: LogoutUseCase,
    private readonly logoutAllUseCase: LogoutAllUseCase,
    @InjectRepository(UserLoginEventOrmEntity)
    private readonly loginEventRepo: Repository<UserLoginEventOrmEntity>,
    @Inject(TOKEN_ISSUER)
    private readonly tokenIssuer: TokenIssuerPort,
    private readonly loginSessionService: LoginSessionService,
    private readonly oauthCodeExchangeService: OAuthCodeExchangeService,
  ) {
    this.logger = new Logger(AuthController.name);
  }

  private readonly logger: Logger;

  @Public()
  @Post('register')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Register a new website user' })
  async register(@Body() payload: RegisterDto): Promise<AuthResponseDto> {
    this.logger.log(`Register attempt: username=${payload.username}`);
    try {
      const result = await this.registerUseCase.execute(payload);
      this.logger.log(`Registration succeeded: username=${payload.username}`);
      return result;
    } catch (error) {
      this.logger.warn(
        `Registration failed: username=${payload.username} reason=${String((error as Error)?.message)}`,
      );
      throw error;
    }
  }

  @Public()
  @Post('signup/request-otp')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Send a clinician sign-up verification code via email, SMS, WhatsApp or Telegram',
  })
  requestSignupOtp(@Body() payload: SignupRequestOtpDto) {
    return this.registerUseCase.requestSignupOtp(payload);
  }

  @Public()
  @Post('signup/verify-otp')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Verify a clinician sign-up verification code' })
  verifySignupOtp(@Body() payload: SignupVerifyOtpDto) {
    return this.registerUseCase.verifySignupOtp(payload);
  }

  @Public()
  @Post('signup/check-identity')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Check sign-up email, phone and username availability and account consistency',
  })
  checkSignupIdentity(@Body() payload: CheckSignupIdentityDto) {
    return this.registerUseCase.checkIdentity(payload);
  }

  @Public()
  @Post('onboard-organization')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({
    summary:
      'Queue organisation onboarding (202; poll /provision/status/:code for progress)',
  })
  onboardOrganization(@Body() payload: OnboardOrganisationDto) {
    return this.onboardOrganisationService.execute(payload);
  }

  @Public()
  @Post('onboarding/request-otp')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Send a phone OTP required before live organisation onboarding',
  })
  requestOnboardingOtp(@Body() payload: WebsiteRequestOtpDto) {
    return this.websiteAuthService.requestOtp(payload.phone, payload.channel ?? 'sms');
  }

  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Authenticate and issue access/refresh tokens' })
  async login(
    @Body() payload: LoginDto,
    @Headers('x-organization-id') organizationHeader?: string,
  ): Promise<AuthResponseDto> {
    this.logger.log(`Login attempt: username=${payload.username}`);
    try {
      const result = await this.loginUseCase.execute(payload, organizationHeader);
      this.logger.log(`Login succeeded: username=${payload.username}`);
      return result;
    } catch (error) {
      this.logger.warn(
        `Login failed: username=${payload.username} reason=${String((error as Error)?.message)}`,
      );
      throw error;
    }
  }

  @Public()
  @Post('refresh-token')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Rotate refresh token and issue a new token pair' })
  refreshToken(@Body() payload: RefreshTokenDto): Promise<AuthResponseDto> {
    return this.refreshTokenUseCase.execute(payload);
  }

  @Public()
  @Post('shopper/request-otp')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Send an OTP to a mobile shopper phone (sms/whatsapp)' })
  shopperRequestOtp(@Body() payload: ShopperRequestOtpDto) {
    return this.shopperAuthService.requestOtp(payload.phone, payload.channel);
  }

  @Public()
  @Post('shopper/verify-otp')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Sign in a mobile shopper by phone (OTP verified client-side)' })
  shopperVerifyOtp(@Body() payload: ShopperVerifyOtpDto): Promise<AuthResponseDto> {
    return this.shopperAuthService.signIn(payload.phone);
  }

  // ── Website (damorex) sign-in: OTP + OAuth ───────────────────

  @Public()
  @Post('website/request-otp')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Send an OTP to a website shopper phone (sms/whatsapp)' })
  websiteRequestOtp(@Body() payload: WebsiteRequestOtpDto) {
    return this.websiteAuthService.requestOtp(payload.phone, payload.channel ?? 'sms');
  }

  @Public()
  @Post('website/verify-otp')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Verify the OTP server-side and sign in by phone' })
  websiteVerifyOtp(@Body() payload: WebsiteVerifyOtpDto): Promise<AuthResponseDto> {
    return this.websiteAuthService.verifyOtpAndSignIn(payload.phone, payload.code);
  }

  // ── Console (admin) sign-in by phone + OTP ──────────────────

  @Public()
  @Post('console/request-otp')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Send an OTP to a staff account phone number' })
  consoleRequestOtp(@Body() payload: WebsiteRequestOtpDto) {
    return this.websiteAuthService.requestConsoleOtp(
      payload.phone,
      payload.channel ?? 'sms',
    );
  }

  @Public()
  @Post('console/verify-otp')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Verify the OTP and sign the staff account in with its own roles',
  })
  consoleVerifyOtp(
    @Body() payload: WebsiteVerifyOtpDto,
  ): Promise<AuthResponseDto> {
    return this.websiteAuthService.verifyConsoleOtpAndSignIn(
      payload.phone,
      payload.code,
    );
  }

  @Public()
  @Post('website/google')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Sign in with a Google access token or ID token (verified server-side)',
  })
  websiteGoogle(@Body() payload: WebsiteOAuthDto): Promise<AuthResponseDto> {
    if (payload.idToken) {
      return this.websiteAuthService.googleSignInWithIdToken(payload.idToken);
    }
    if (!payload.accessToken) {
      throw new BadRequestException('Provide a Google accessToken or idToken');
    }
    return this.websiteAuthService.googleSignIn(payload.accessToken);
  }

  @Public()
  @Post('website/facebook')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Sign in with a Facebook access token (verified server-side)' })
  websiteFacebook(@Body() payload: WebsiteOAuthDto): Promise<AuthResponseDto> {
    return this.websiteAuthService.facebookSignIn(payload.accessToken ?? '');
  }

  @Public()
  @Post('oauth/google')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Sign in with a Google access token or ID token for any consumer channel (link-by-verified-email or auto-register)',
  })
  oauthGoogle(@Body() payload: WebsiteOAuthDto): Promise<AuthResponseDto> {
    return this.websiteAuthService.oauthGoogleSignInForChannel(
      payload,
      payload.channel ?? 'website',
    );
  }

  @Public()
  @Post('oauth/facebook')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Sign in with a Facebook access token for any consumer channel (link-by-verified-email or auto-register)',
  })
  oauthFacebook(@Body() payload: WebsiteOAuthDto): Promise<AuthResponseDto> {
    return this.websiteAuthService.oauthFacebookSignInForChannel(
      payload.accessToken ?? '',
      payload.channel ?? 'website',
    );
  }

  @Public()
  @Post('oauth/:provider/exchange')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Exchange an authorization code (+ PKCE verifier) for our own token pair — the browser never receives a provider token',
  })
  oauthCodeExchange(
    @Param('provider') provider: string,
    @Body() payload: OAuthCodeExchangeDto,
  ): Promise<AuthResponseDto> {
    return this.oauthCodeExchangeService.exchange(provider, payload);
  }

  @Public()
  @Post('website/forgot-password')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Email a password-reset link to a website shopper' })
  websiteForgotPassword(@Body() payload: WebsiteForgotPasswordDto) {
    return this.websiteAccountService.requestPasswordReset(payload.email);
  }

  @Public()
  @Post('website/reset-password')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Reset a website shopper password with a reset token' })
  websiteResetPassword(@Body() payload: WebsiteResetPasswordDto) {
    return this.websiteAccountService.resetPassword(payload.token, payload.password);
  }

  @Public()
  @Post('website/request-email-verification')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Email a verification link to a website shopper' })
  websiteRequestEmailVerification(@Body() payload: WebsiteRequestEmailVerificationDto) {
    return this.websiteAccountService.requestEmailVerification(payload.email);
  }

  @Public()
  @Post('website/verify-email')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Verify a website shopper email with a verification token' })
  websiteVerifyEmail(@Body() payload: WebsiteVerifyEmailDto) {
    return this.websiteAccountService.verifyEmail(payload.token);
  }

  @Public()
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Revoke the presented refresh token (sign out this device)' })
  async logout(@Body() payload: RefreshTokenDto): Promise<void> {
    this.logger.log('Logout attempt: revoking refresh token (this device)');
    try {
      await this.logoutUseCase.execute(payload);
      this.logger.log('Logout succeeded: refresh token revoked (this device)');
    } catch (error) {
      this.logger.warn(
        `Logout failed: reason=${String((error as Error)?.message)}`,
      );
      throw error;
    }
  }

  @Public()
  @Post('logout-all')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Revoke all refresh tokens for the user (sign out every device)' })
  async logoutAll(
    @Headers('authorization') authHeader: string | undefined,
    @Body() payload: LogoutAllDto,
  ): Promise<void> {
    this.logger.log('Logout-all attempt: revoking all refresh tokens for user');
    try {
      await this.logoutAllUseCase.execute(authHeader, payload.refreshToken);
      this.logger.log('Logout-all succeeded: all refresh tokens revoked');
    } catch (error) {
      this.logger.warn(
        `Logout-all failed: reason=${String((error as Error)?.message)}`,
      );
      throw error;
    }
  }

  @Public()
  @Get('session-policy')
  @ApiOperation({
    summary:
      'Token lifetimes (no secrets) — lets clients show when a session will be refreshed and when it expires',
  })
  getSessionPolicy(): TokenPolicy {
    return this.tokenIssuer.getPolicy();
  }

  @Get('provisioning')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: "Get the current organisation's provisioning job state" })
  provisioning(@CurrentUser() currentUser: RequestUser) {
    return this.onboardOrganisationService.statusForOrganization(currentUser.organizationId);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get current user profile with modules' })
  me(@CurrentUser() currentUser: RequestUser): MeResponse {
    this.logger.debug(
      `Profile accessed: user=${currentUser.sub} username=${currentUser.username} org=${currentUser.organizationId ?? null}`,
    );
    const fullName =
      [currentUser.firstName, currentUser.lastName]
        .filter((part): part is string => Boolean(part && part.trim()))
        .join(' ')
        .trim() ||
      currentUser.displayName?.trim() ||
      null;

    return {
      id: currentUser.sub,
      username: currentUser.username,
      name: fullName ?? currentUser.username,
      firstName: currentUser.firstName ?? null,
      lastName: currentUser.lastName ?? null,
      displayName: currentUser.displayName ?? null,
      dateOfBirth: currentUser.dateOfBirth ?? null,
      gender: currentUser.gender ?? null,
      pictureUrl: currentUser.pictureUrl ?? null,
      roles: currentUser.roles,
      permissions: currentUser.permissions,
      modules: getUserModules(currentUser.permissions, currentUser.roles),
      // Phase 1 of the access-control plan: permissions resolve from the
      // user's org-scoped roles. 'user' (direct user grants) arrives later.
      permissionMode: 'org',
    };
  }

  @Get('me/activity')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Get current user login/refresh activity' })
  async activity(
    @CurrentUser() currentUser: RequestUser,
  ): Promise<{
    lastLoginAt: string | null;
    loginCount: number;
    refreshCount: number;
    activeSessions: number;
    lastRefreshAt: string | null;
    lastLogoutAt: string | null;
  }> {
    const [latest, loginCount, refreshCount, activeSessions, latestSession] = await Promise.all([
      this.loginEventRepo.findOne({
        where: { userId: currentUser.sub },
        order: { createdAt: 'DESC' },
      }),
      this.loginEventRepo.count({ where: { userId: currentUser.sub, eventType: 'login' } }),
      this.loginEventRepo.count({ where: { userId: currentUser.sub, eventType: 'refresh' } }),
      this.loginSessionService.countActive(currentUser.sub),
      this.loginSessionService.findLatest(currentUser.sub),
    ]);
    return {
      lastLoginAt: latest?.createdAt?.toISOString() ?? null,
      loginCount,
      refreshCount,
      activeSessions,
      lastRefreshAt: latestSession?.lastRefreshAt?.toISOString() ?? null,
      lastLogoutAt: latestSession?.logoutAt?.toISOString() ?? null,
    };
  }

  /**
   * Session audit trail: one row per login with where it came from, when it was
   * last refreshed and when/why it ended.
   *
   * Defaults to the caller's own sessions. Passing `?userId=` for someone else
   * requires `admin` / `super_admin`, and non-super-admins are scoped to their
   * own organisation.
   */
  @Get('sessions')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'List login sessions (audit trail)' })
  async sessions(
    @CurrentUser() currentUser: RequestUser,
    @Query() query: SessionListQueryDto,
  ): Promise<{ data: SessionResponseDto[]; meta: { page: number; limit: number; total: number } }> {
    const isSuperAdmin = currentUser.roles?.includes('super_admin') ?? false;
    const isAdmin = isSuperAdmin || (currentUser.roles?.includes('admin') ?? false);
    const targetUserId = query.userId ?? currentUser.sub;

    if (targetUserId !== currentUser.sub && !isAdmin) {
      throw new ForbiddenException('You can only read your own sessions');
    }

    const page = query.page ?? 1;
    const limit = query.limit ?? 25;
    const { data, total } = await this.loginSessionService.list({
      userId: targetUserId,
      // A non-super-admin admin only sees sessions inside their organisation.
      organizationId:
        targetUserId === currentUser.sub || isSuperAdmin
          ? undefined
          : currentUser.organizationId || undefined,
      active: query.active === undefined ? undefined : query.active === 'true',
      ip: query.ip?.trim() || undefined,
      from: query.from ? new Date(query.from) : undefined,
      to: query.to ? new Date(query.to) : undefined,
      sortBy: query.sortBy,
      sortOrder: query.sortOrder,
      limit,
      offset: (page - 1) * limit,
    });

    return {
      data: data as SessionResponseDto[],
      meta: { page, limit, total },
    };
  }
}
