import { BadRequestException } from '@nestjs/common';
import { ConversationClient } from './conversation-client.service';

describe('ConversationClient.sendNotification', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
  });

  function mockFetch(response: {
    ok?: boolean;
    status?: number;
    body?: unknown;
  }) {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: response.ok ?? true,
      status: response.status ?? 200,
      json: jest.fn().mockResolvedValue(response.body ?? {}),
    });
    global.fetch = fetchMock as unknown as typeof fetch;
    return fetchMock;
  }

  function makeClient() {
    const configService = {
      get: jest.fn((key: string, fallback?: string) => {
        if (key === 'CONVERSATION_SERVICE_URL') return 'http://conversation:8004/api/';
        if (key === 'INTERNAL_API_KEY') return 'internal-key';
        return fallback;
      }),
    };
    return new ConversationClient(configService as never);
  }

  it('posts templateCode and channelCode directly without eventKey', async () => {
    const fetchMock = mockFetch({
      body: { sent: 1, failed: 0, skipped: 0, deliveries: ['d1'] },
    });

    await makeClient().sendNotification({
      templateCode: 'clinician_signup_verification',
      channelCode: 'ZOHO_EHEALTHWARES_SMTP',
      recipients: { email: 'ada@example.com' },
      context: { name: 'Ada', code: '123456' },
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://conversation:8004/api/notification-dispatch/send');
    expect(init.headers).toMatchObject({
      'content-type': 'application/json',
      'x-api-key': 'internal-key',
    });
    const body = JSON.parse(init.body);
    expect(body).toEqual({
      templateCode: 'clinician_signup_verification',
      channelCode: 'ZOHO_EHEALTHWARES_SMTP',
      recipients: { email: 'ada@example.com' },
      context: { name: 'Ada', code: '123456' },
    });
    expect(body).not.toHaveProperty('eventKey');
    expect(body).not.toHaveProperty('dispatchId');
  });

  it('throws when conversation skips the notification', async () => {
    mockFetch({ body: { sent: 0, failed: 0, skipped: 1 } });

    await expect(
      makeClient().sendNotification({
        templateCode: 'clinician_signup_verification',
        channelCode: 'ZOHO_EHEALTHWARES_SMTP',
        recipients: { email: 'ada@example.com' },
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('throws when conversation reports a failed delivery', async () => {
    mockFetch({ body: { sent: 0, failed: 1, skipped: 0 } });

    await expect(
      makeClient().sendNotification({
        templateCode: 'clinician_signup_verification',
        channelCode: 'ZOHO_EHEALTHWARES_SMTP',
        recipients: { email: 'ada@example.com' },
      }),
    ).rejects.toThrow('failed to send');
  });
});
