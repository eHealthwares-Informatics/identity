import { BadRequestException } from '@nestjs/common';
import { SignupVerificationService } from './signup-verification.service';
import type { ConversationClient } from './conversation-client.service';
import type { PasswordHasherPort } from './password-hasher.port';

function buildHarness(config: Record<string, string> = {}) {
  const repo = {
    count: jest.fn().mockResolvedValue(0),
    update: jest.fn().mockResolvedValue(undefined),
    save: jest.fn((value) => Promise.resolve(value)),
    create: jest.fn((value) => value),
  };
  const passwordHasher: jest.Mocked<PasswordHasherPort> = {
    hash: jest.fn().mockResolvedValue('hashed-code'),
    verify: jest.fn(),
    needsRehash: jest.fn().mockReturnValue(false),
  };
  const configService = {
    get: jest.fn((key: string, fallback?: string) => config[key] ?? fallback),
  };
  const conversationClient = {
    sendNotification: jest
      .fn()
      .mockResolvedValue(undefined),
  };
  const service = new SignupVerificationService(
    repo as never,
    passwordHasher,
    configService as never,
    conversationClient as unknown as ConversationClient,
  );
  return { service, repo, passwordHasher, configService, conversationClient };
}

describe('SignupVerificationService OTP dispatch', () => {
  it('sends the email OTP with templateCode + ZOHO_EHEALTHWARES_SMTP channelCode', async () => {
    const { service, conversationClient } = buildHarness();

    const result = await service.requestOtp({
      channel: 'email',
      email: 'Ada@Example.com',
      name: 'Ada',
    });

    expect(result).toMatchObject({ sent: true, channel: 'email' });
    expect(conversationClient.sendNotification).toHaveBeenCalledTimes(1);
    const input = conversationClient.sendNotification.mock.calls[0][0];
    expect(input).toEqual({
      templateCode: 'clinician_signup_verification',
      channelCode: 'ZOHO_EHEALTHWARES_SMTP',
      recipients: { email: 'ada@example.com' },
      context: expect.objectContaining({
        name: 'Ada',
        code: result.code,
        ttl: 10,
        facilityName: 'MyAIha',
        channel: 'email',
        dateGenerated: expect.any(String),
      }),
    });
    expect(input).not.toHaveProperty('eventKey');
    expect(input).not.toHaveProperty('dispatchId');
  });

  it.each([
    ['sms', 'HEALTHSTACK_NBSMS'],
    ['whatsapp', 'WHATSAPP_EHEALTHWARES'],
    ['telegram', 'EHEALTHWARES_TELEGRAM_MYAIHA'],
  ] as const)(
    'maps %s sign-up OTPs to channelCode %s',
    async (channel, channelCode) => {
      const { service, conversationClient } = buildHarness();

      await service.requestOtp({ channel, phone: '+2348000000000' });

      expect(conversationClient.sendNotification).toHaveBeenCalledWith(
        expect.objectContaining({
          templateCode: 'clinician_signup_verification',
          channelCode,
          recipients: { phone: '+2348000000000' },
          context: expect.objectContaining({ channel }),
        }),
      );
    },
  );

  it('allows overriding a channel code via environment config', async () => {
    const { service, conversationClient } = buildHarness({
      SIGNUP_OTP_EMAIL_CHANNEL_CODE: 'CUSTOM_SMTP',
    });

    await service.requestOtp({ channel: 'email', email: 'ada@example.com' });

    expect(conversationClient.sendNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        templateCode: 'clinician_signup_verification',
        channelCode: 'CUSTOM_SMTP',
      }),
    );
  });

  it('fails visibly when conversation rejects the notification', async () => {
    const { service, conversationClient } = buildHarness();
    conversationClient.sendNotification.mockRejectedValueOnce(
      new Error('notification failed to send'),
    );

    await expect(
      service.requestOtp({ channel: 'email', email: 'ada@example.com' }),
    ).rejects.toThrow(
      new BadRequestException(
        'Could not send verification code. Please try again.',
      ),
    );
  });

  it('explains a Telegram phone with no linked chat', async () => {
    const { service, conversationClient } = buildHarness();
    conversationClient.sendNotification.mockRejectedValueOnce(
      new Error(
        'notification clinician_signup_verification failed to send: Telegram chat id missing on receiver participant (externalId)',
      ),
    );

    await expect(
      service.requestOtp({ channel: 'telegram', phone: '08022224166' }),
    ).rejects.toThrow(
      new BadRequestException(
        'No Telegram chat is linked to this phone number. Open @myaiha_bot, send /phone and share this number, or change the phone number in your form to the one you shared on Telegram.',
      ),
    );
  });
});
