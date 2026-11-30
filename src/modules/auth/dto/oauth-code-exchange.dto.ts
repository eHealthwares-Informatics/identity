import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

/**
 * Authorization-code + PKCE exchange.
 *
 * The SPA never sees a provider access token: it sends the one-time `code`
 * and the `code_verifier` it kept locally, and identity performs the token
 * request using the app secret (confidential client) plus the verifier.
 */
export class OAuthCodeExchangeDto {
  @ApiProperty({ description: 'Authorization code from the provider redirect' })
  @IsString()
  @MinLength(8)
  @MaxLength(4096)
  code!: string;

  @ApiProperty({
    description:
      'PKCE code_verifier (43–128 chars). Required for providers that support PKCE (Google).',
  })
  @IsOptional()
  @IsString()
  @MinLength(43)
  @MaxLength(128)
  codeVerifier?: string;

  @ApiProperty({
    description:
      'The exact redirect_uri used in the authorize request — it must match or the provider rejects the exchange.',
  })
  @IsString()
  @MaxLength(2048)
  redirectUri!: string;

  @ApiPropertyOptional({
    description: 'Tenant channel to bind the resulting session to',
    enum: ['website', 'console', 'shopper', 'emr'],
    default: 'website',
  })
  @IsOptional()
  @IsIn(['website', 'console', 'shopper', 'emr'])
  channel?: 'website' | 'console' | 'shopper' | 'emr';
}
