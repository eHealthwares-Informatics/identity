import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';

/**
 * A provider grant captured in the browser (Facebook Login for Business).
 *
 * `signedRequest` is the proof we can check without calling the provider: it
 * is HMAC-signed with the app secret for that app, so identity verifies it
 * exactly like the deauthorize/deletion callbacks before storing anything.
 * `accessToken` cannot be validated offline — it is stored as-is and marked
 * active; the WhatsApp registration job is what first exercises it.
 */
export class CreateProviderConnectionDto {
  @ApiProperty({ description: 'Provider access token from the business login' })
  @IsString()
  @MaxLength(4096)
  accessToken!: string;

  @ApiProperty({ description: 'signed_request from the same login response' })
  @IsString()
  @MaxLength(8192)
  signedRequest!: string;

  @ApiPropertyOptional({ description: 'Comma-separated granted scopes/assets' })
  @IsOptional()
  @IsString()
  @MaxLength(4096)
  grantedScopes?: string;

  @ApiPropertyOptional({ description: 'Token lifetime in seconds' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  expiresIn?: number;

  @ApiPropertyOptional({ description: 'Provider API domain, e.g. facebook' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  graphDomain?: string;

  @ApiPropertyOptional({ description: 'Organisation to bind the grant to' })
  @IsOptional()
  @IsString()
  organizationId?: string;
}
