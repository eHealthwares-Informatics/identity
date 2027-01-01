import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  Length,
} from 'class-validator';

export const SIGNUP_VERIFICATION_CHANNELS = [
  'email',
  'sms',
  'whatsapp',
  'telegram',
] as const;

export type SignupVerificationChannel =
  (typeof SIGNUP_VERIFICATION_CHANNELS)[number];

export class SignupRequestOtpDto {
  @ApiProperty({ enum: SIGNUP_VERIFICATION_CHANNELS })
  @IsIn(SIGNUP_VERIFICATION_CHANNELS)
  channel!: SignupVerificationChannel;

  @ApiPropertyOptional({ example: 'clinician@example.com' })
  @IsOptional()
  @IsEmail()
  email?: string;

  @ApiPropertyOptional({ example: '08031234567' })
  @IsOptional()
  @IsString()
  phone?: string;

  @ApiPropertyOptional({ example: 'Amaka Okafor' })
  @IsOptional()
  @IsString()
  name?: string;
}

export class SignupVerifyOtpDto extends SignupRequestOtpDto {
  @ApiProperty({ example: '123456' })
  @IsString()
  @IsNotEmpty()
  @Length(4, 8)
  code!: string;
}

/** Presence / consistency check for the sign-up Identity tab. */
export class CheckSignupIdentityDto {
  @ApiPropertyOptional({ example: 'clinician@example.com' })
  @IsOptional()
  @IsString()
  email?: string;

  @ApiPropertyOptional({ example: '08031234567' })
  @IsOptional()
  @IsString()
  phone?: string;

  @ApiPropertyOptional({ example: 'amaka.okafor' })
  @IsOptional()
  @IsString()
  username?: string;
}
