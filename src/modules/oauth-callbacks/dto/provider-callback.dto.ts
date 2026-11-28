import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, MaxLength } from 'class-validator';

/**
 * Union of the field names providers use for the signed payload:
 * Facebook/Meta send `signed_request` form-encoded; some providers nest it in
 * `signedRequest` or post a bare `token`. Accept all three.
 */
export class ProviderCallbackDto {
  @ApiPropertyOptional({
    description: 'Signed payload: "<base64url signature>.<base64url body>"',
  })
  @IsOptional()
  @IsString()
  @MaxLength(8192)
  @Transform(trimmed)
  signed_request?: string;

  @ApiPropertyOptional({ description: 'camelCase alias for signed_request' })
  @IsOptional()
  @IsString()
  @MaxLength(8192)
  @Transform(trimmed)
  signedRequest?: string;

  @ApiPropertyOptional({ description: 'Bare token, when a provider sends one' })
  @IsOptional()
  @IsString()
  @MaxLength(8192)
  @Transform(trimmed)
  token?: string;
}

function trimmed({ value }: { value: unknown }): unknown {
  return typeof value === 'string' ? value.trim() : value;
}
