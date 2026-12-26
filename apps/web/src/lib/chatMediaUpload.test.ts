import { afterEach, describe, expect, it, vi } from 'vitest';
import { uploadChatMediaWithPresign } from './chatMediaUpload';

describe('uploadChatMediaWithPresign', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('aborts an in-flight R2 upload without retrying through the API proxy', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            mode: 'r2',
            id: 'upload-1',
            objectKey: 'chat/upload-1',
            uploadUrl: 'https://storage.example/upload',
            publicUrl: 'https://storage.example/media',
            commitToken: 'commit-1',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockImplementationOnce(
        (_input, init) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener(
              'abort',
              () => reject(new DOMException('Upload cancelled', 'AbortError')),
              { once: true },
            );
          }),
      );
    vi.stubGlobal('fetch', fetchMock);

    const controller = new AbortController();
    const upload = uploadChatMediaWithPresign(
      new File(['image'], 'image.png', { type: 'image/png' }),
      'token',
      'public-chat',
      controller.signal,
    );
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    controller.abort();

    await expect(upload).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
