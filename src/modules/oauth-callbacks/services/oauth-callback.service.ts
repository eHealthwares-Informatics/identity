import {
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { randomBytes } from 'node:crypto';
import { Repository } from 'typeorm';
import {
  ProviderDataRequestKind,
  ProviderDataRequestOrmEntity,
} from '../entities/provider-data-request.orm-entity';
import { SignedRequestVerifierRegistry } from '../providers/signed-request-verifier.registry';

/** Caller metadata captured with every callback row. */
export type CallbackContext = {
  ip?: string | null;
  userAgent?: string | null;
};

/** The reply providers expect to a data-deletion request. */
export type DataDeletionReply = {
  url: string;
  confirmation_code: string;
};

/** Public (unauthenticated) status view for a confirmation code. */
export type DataRequestStatusView = {
  provider: string;
  confirmation_code: string;
  kind: ProviderDataRequestKind;
  status: string;
  received_at: string;
  processed_at: string | null;
};

const DEFAULT_PUBLIC_BASE_URL = 'https://app.ehealthwares.com/api/identity';

/**
 * Provider-agnostic record of app-level OAuth callbacks:
 *
 *  - deauthorize    — recorded and immediately completed (the row *is* the
 *                     audit trail; there is nothing else to do).
 *  - data deletion  — recorded as `received` with a confirmation code so the
 *                     deletion itself can be carried out (and its progress
 *                     reported) without ever losing the original request.
 *
 * Nothing here touches user records: an operator/worker flips `status` and
 * `processed_at` once the deletion has actually run. Keeping the two steps
 * apart means a forged or accidental callback can never destroy data.
 */
@Injectable()
export class OAuthCallbackService {
  private readonly logger = new Logger(OAuthCallbackService.name);

  constructor(
    @InjectRepository(ProviderDataRequestOrmEntity)
    private readonly repository: Repository<ProviderDataRequestOrmEntity>,
    private readonly verifiers: SignedRequestVerifierRegistry,
    private readonly configService: ConfigService,
  ) {}

  /** POST /auth/:provider/deauthorize */
  async recordDeauthorize(
    provider: string,
    raw: string,
    context: CallbackContext,
  ): Promise<{ status: 'ok' }> {
    const row = await this.store(provider, 'deauthorize', raw, context);
    row.status = 'completed';
    row.processedAt = new Date();
    await this.repository.save(row);

    this.logger.log(
      `Deauthorize recorded: provider=${provider} subject=${row.providerUserId ?? 'unknown'} row=${row.id}`,
    );
    return { status: 'ok' };
  }

  /** POST /auth/:provider/data-deletion */
  async recordDataDeletion(
    provider: string,
    raw: string,
    context: CallbackContext,
  ): Promise<DataDeletionReply> {
    const row = await this.store(provider, 'data_deletion', raw, context);
    const confirmationCode = randomBytes(16).toString('hex');
    row.confirmationCode = confirmationCode;
    await this.repository.save(row);

    this.logger.log(
      `Data deletion recorded: provider=${provider} subject=${row.providerUserId ?? 'unknown'} code=${confirmationCode} row=${row.id}`,
    );

    return {
      url: `${this.publicBaseUrl()}/auth/${provider}/data-deletion/status/${confirmationCode}`,
      confirmation_code: confirmationCode,
    };
  }

  /** GET /auth/:provider/data-deletion/status/:code */
  async getStatus(
    provider: string,
    confirmationCode: string,
  ): Promise<DataRequestStatusView> {
    const row = await this.repository.findOne({
      where: { provider, confirmationCode },
    });
    if (!row) {
      throw new NotFoundException('Unknown confirmation code');
    }

    return {
      provider: row.provider,
      confirmation_code: row.confirmationCode as string,
      kind: row.kind,
      status: row.status,
      received_at: row.receivedAt.toISOString(),
      processed_at: row.processedAt ? row.processedAt.toISOString() : null,
    };
  }

  /**
   * Verify + persist an inbound callback. Invalid signatures are stored too
   * (that is how attempts show up in an audit) but rejected to the caller.
   */
  private async store(
    provider: string,
    kind: ProviderDataRequestKind,
    raw: string,
    context: CallbackContext,
  ): Promise<ProviderDataRequestOrmEntity> {
    const { valid, subject, payload } = this.verifiers.get(provider).verify(raw);

    const row = this.repository.create({
      provider,
      kind,
      providerUserId: subject,
      status: 'received',
      signatureValid: valid,
      signedRequest: raw,
      payload,
      requestIp: context.ip ?? null,
      requestUserAgent: context.userAgent ?? null,
      errorMessage: valid ? null : 'signature mismatch',
    });
    const saved = await this.repository.save(row);

    if (!valid) {
      this.logger.warn(
        `Rejected ${kind} callback: signature mismatch (provider=${provider} subject=${subject ?? 'unknown'} row=${saved.id})`,
      );
      throw new ForbiddenException('Invalid signed request signature');
    }

    return saved;
  }

  private publicBaseUrl(): string {
    const configured = this.configService
      .get<string>('IDENTITY_PUBLIC_BASE_URL')
      ?.trim();
    return (configured || DEFAULT_PUBLIC_BASE_URL).replace(/\/+$/, '');
  }
}
