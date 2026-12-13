import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { IdentityRegistryService } from '../services/identity-registry.service';
import { InternalApiKeyGuard } from '../guards/internal-api-key.guard';
import { UpdateIdentityPhoneDto } from '../dto/update-identity-phone.dto';

type LookupDto = {
  organizationId?: string | null;
  phone?: string | null;
  email?: string | null;
  username?: string | null;
};

type ClaimDto = LookupDto & {
  name?: string;
  module: string;
  artifactType: string;
  artifactId: string;
  createdBy?: string | null;
};

/**
 * Internal registry API for the other services.
 *
 * Lookup is a POST so phone numbers never appear in a URL or an access log.
 * Claim is the enforcement point: a clash returns 409 with the current owner and
 * is written to the identity outbox for audit.
 */
@ApiTags('identities')
@UseGuards(InternalApiKeyGuard)
@Controller('internal/identities')
export class InternalIdentitiesController {
  constructor(private readonly registry: IdentityRegistryService) {}

  @Post('lookup')
  @ApiOperation({ summary: 'Who owns this phone/email/username in the org?' })
  lookup(@Body() dto: LookupDto) {
    return this.registry.lookup(dto);
  }

  @Post('claim')
  @ApiOperation({ summary: 'Link a module artifact to a person (or create one)' })
  claim(@Body() dto: ClaimDto) {
    return this.registry.claim(dto);
  }

  @Post('reconcile')
  @ApiOperation({ summary: 'Run the duplicate scan (also the fresh-DB backfill)' })
  reconcile(@Body() dto: { organizationId?: string | null }) {
    return this.registry.reconcile(dto?.organizationId ?? null);
  }

  @Post('backfill')
  @ApiOperation({ summary: 'Claim a batch of existing artifacts (fresh-DB backfill)' })
  backfill(
    @Body()
    dto: {
      organizationId?: string | null;
      artifacts: Array<{
        module: string;
        artifactType: string;
        artifactId: string;
        name?: string;
        phone?: string | null;
        email?: string | null;
        roleCode?: string | null;
      }>;
    },
  ) {
    return this.registry.backfill(dto?.organizationId ?? null, dto?.artifacts ?? []);
  }

  @Patch(':userId/phone')
  @ApiOperation({
    summary: 'Update a person phone number (unique per organisation)',
  })
  updatePhone(
    @Param('userId') userId: string,
    @Body() dto: UpdateIdentityPhoneDto,
  ) {
    return this.registry.updatePhone({
      userId,
      phone: dto.phone,
      organizationId: dto.organizationId,
    });
  }

  @Get(':userId')
  @ApiOperation({
    summary: 'A person, their role codes and every module artifact linked to them',
  })
  person(@Param('userId') userId: string) {
    return this.registry.person(userId);
  }
}
