import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/**
 * Sends transactional messages (SMS / WhatsApp) through the conversation
 * service's channel API. The channel `code` selects the outbound sender.
 */
@Injectable()
export class ConversationClient {
  private readonly logger = new Logger(ConversationClient.name);

  constructor(private readonly configService: ConfigService) {}

  private baseUrl(): string {
    return this.configService
      .get<string>('CONVERSATION_SERVICE_URL', 'http://localhost:8090/api')
      .replace(/\/$/, '');
  }

  async send(
    code: string,
    phone: string,
    title: string,
    message: string,
    options?: { templateName?: string; components?: unknown[] },
  ): Promise<void> {
    await this.post({ code, phone, title, message }, options);
  }

  /**
   * Send a transactional email (e.g. a password-reset or verification link)
   * through the channel selected by `code`. Same channel API as [send], but
   * addressed by email instead of phone.
   */
  async sendEmail(
    code: string,
    email: string,
    title: string,
    message: string,
  ): Promise<void> {
    await this.post({ code, email, title, message });
  }

  /**
   * Dispatch a notification through the conversation notification-dispatch API.
   * Either address the event (`eventKey`, resolved via dispatch rules) or send
   * directly with `templateCode` + `channelCode`. Service-to-service auth uses
   * the shared INTERNAL_API_KEY header.
   */
  async sendNotification(input: {
    eventKey?: string;
    templateCode?: string;
    channelCode?: string;
    recipients?: { email?: string; phone?: string };
    context?: Record<string, unknown>;
    organisationCode?: string;
    organizationId?: string | null;
  }): Promise<void> {
    const url = `${this.baseUrl()}/notification-dispatch/send`;
    const apiKey = this.configService.get<string>('INTERNAL_API_KEY') ?? '';
    const label =
      input.templateCode ?? input.eventKey ?? input.channelCode ?? 'notification';
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(apiKey ? { 'x-api-key': apiKey } : {}),
        },
        body: JSON.stringify({
          ...(input.eventKey ? { eventKey: input.eventKey } : {}),
          ...(input.templateCode ? { templateCode: input.templateCode } : {}),
          ...(input.channelCode ? { channelCode: input.channelCode } : {}),
          ...(input.recipients ? { recipients: input.recipients } : {}),
          context: input.context ?? {},
          ...(input.organisationCode
            ? { organisationCode: input.organisationCode }
            : {}),
          ...(input.organizationId !== undefined
            ? { organizationId: input.organizationId }
            : {}),
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(
          data?.message || `conversation responded ${res.status}`,
        );
      }
      if (
        data &&
        typeof data.sent === 'number' &&
        data.sent === 0 &&
        typeof data.failed === 'number' &&
        data.failed === 0
      ) {
        throw new Error(`notification ${label} was not delivered (skipped)`);
      }
      if (data && typeof data.failed === 'number' && data.failed > 0 && data.sent === 0) {
        const detail =
          typeof data.error === 'string' && data.error.trim()
            ? `: ${data.error.trim()}`
            : '';
        throw new Error(`notification ${label} failed to send${detail}`);
      }
    } catch (error: any) {
      this.logger.error(
        `Failed to dispatch notification ${label}: ${error.message}`,
      );
      throw new BadRequestException(
        error.message || 'Could not send notification',
      );
    }
  }

  /**
   * Create (or reuse) a conversation participant for an identity user.
   * Best-effort: chat provisioning must never fail registration.
   */
  async createParticipant(input: {
    userId: string;
    externalId?: string;
    firstName?: string;
    lastName?: string;
    email?: string;
    phone?: string;
    metadata?: Record<string, unknown>;
  }): Promise<void> {
    const url = `${this.baseUrl()}/participants`;
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          ...input,
          externalId: input.externalId ?? input.userId,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        this.logger.warn(
          `Could not create conversation participant for user ${input.userId}: ${
            data?.message || `conversation responded ${res.status}`
          }`,
        );
      }
    } catch (error: any) {
      this.logger.warn(
        `Could not create conversation participant for user ${input.userId}: ${error.message}`,
      );
    }
  }

  private async post(
    recipient: { code: string; phone?: string; email?: string; title: string; message: string },
    options?: { templateName?: string; components?: unknown[] },
  ): Promise<void> {
    const url = `${this.baseUrl()}/channels/send-message`;
    try {
      const payload: Record<string, unknown> = { ...recipient };
      if (options?.templateName) payload.templateName = options.templateName;
      if (options?.components) payload.components = options.components;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(
          data?.message || `conversation responded ${res.status}`,
        );
      }
      if (data?.status === 'FAILED') {
        throw new Error(
          data?.payload?.error || data?.message || 'SMS provider rejected the message',
        );
      }
    } catch (error: any) {
      this.logger.error(
        `Failed to send ${recipient.code} message to ${recipient.phone ?? recipient.email}: ${error.message}`,
      );
      throw new BadRequestException(error.message || 'Could not send message');
    }
  }
}
