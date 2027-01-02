import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsArray,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

export class RegisterDto {
  @ApiProperty({ example: 'newuser', description: 'Desired username' })
  @IsString()
  @IsNotEmpty()
  username!: string;

  @ApiProperty({ example: 'password', description: 'Password (min 6 characters)' })
  @IsString()
  @MinLength(6)
  password!: string;

  @ApiPropertyOptional({ example: 'https://res.cloudinary.com/.../avatar.jpg' })
  @IsOptional()
  @IsString()
  @MaxLength(2048)
  pictureUrl?: string;

  @ApiPropertyOptional({ example: 'Amaka' })
  @IsOptional()
  @IsString()
  firstName?: string;

  @ApiPropertyOptional({ example: 'Okafor' })
  @IsOptional()
  @IsString()
  lastName?: string;

  @ApiPropertyOptional({ example: '+1234567890' })
  @IsOptional()
  @IsString()
  phone?: string;

  @ApiPropertyOptional({ example: 'user@example.com' })
  @IsOptional()
  @IsString()
  email?: string;

  @ApiPropertyOptional({
    example: 'Nigeria — MBBS',
    description: 'Clinician qualification / profession used to assign the onboarding role',
  })
  @IsOptional()
  @IsString()
  qualification?: string;

  @ApiPropertyOptional({
    example: 'Doctor',
    description: 'Clinician profession derived from certifications',
  })
  @IsOptional()
  @IsString()
  clinicalProfession?: string;

  @ApiPropertyOptional({
    type: [Object],
    description: 'Certifications collected during clinician sign-up',
  })
  @IsOptional()
  @IsArray()
  certifications?: Array<Record<string, unknown>>;

  @ApiPropertyOptional({ example: '123456', description: 'Email verification code' })
  @IsOptional()
  @IsString()
  emailVerificationCode?: string;

  @ApiPropertyOptional({ example: '123456', description: 'SMS verification code' })
  @IsOptional()
  @IsString()
  smsVerificationCode?: string;

  @ApiPropertyOptional({ example: '123456', description: 'WhatsApp verification code' })
  @IsOptional()
  @IsString()
  whatsappVerificationCode?: string;

  @ApiPropertyOptional({ example: '123456', description: 'Telegram verification code' })
  @IsOptional()
  @IsString()
  telegramVerificationCode?: string;
}
