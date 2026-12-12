import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsOptional, IsString } from 'class-validator';

/**
 * Body for `PATCH /internal/identities/:userId/phone`.
 *
 * `organizationId` is optional: when supplied it scopes the update to that
 * organisation and a different tenant's person is reported as not found.
 */
export class UpdateIdentityPhoneDto {
  @ApiProperty({
    example: '08030000040',
    description: 'Phone number in any common format; stored normalised',
  })
  @IsString()
  @IsNotEmpty()
  phone!: string;

  @ApiPropertyOptional({
    description: 'Organisation the person must belong to',
    nullable: true,
  })
  @IsOptional()
  @IsString()
  organizationId?: string | null;
}
