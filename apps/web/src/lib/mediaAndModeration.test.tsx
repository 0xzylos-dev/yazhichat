import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { AttachmentCard } from '../components/AttachmentCard';
import {
  getDefaultModerationDuration,
  getModerationDurationMinutes,
} from '../components/ModerationActionControls';
import {
  getChatMediaUploadCategory,
  getChatMediaUploadError,
  MAX_CHAT_VIDEO_BYTES,
} from './chatMediaUpload';

describe('chat uploads', () => {
  it('recognizes GIFs and enforces the video size boundary', () => {
    expect(getChatMediaUploadCategory('image/gif')).toBe('image');
    const video = new File([new Uint8Array(MAX_CHAT_VIDEO_BYTES)], 'clip.mp4', {
      type: 'video/mp4',
    });
    expect(getChatMediaUploadError(video)).toBeNull();
    const oversized = new File([video, 'x'], 'clip.mp4', {
      type: 'video/mp4',
    });
    expect(getChatMediaUploadError(oversized)).toContain('7.5 MB');
  });

  it('rejects empty and unsupported files', () => {
    expect(getChatMediaUploadError(new File([], 'empty.png', { type: 'image/png' }))).toContain('empty');
    expect(getChatMediaUploadError(new File(['x'], 'file.txt', { type: 'text/plain' }))).toBeTruthy();
  });
});

describe('chat media rendering', () => {
  it('hides audio filenames and offers GIF fullscreen viewing', () => {
    const audio = renderToStaticMarkup(
      <AttachmentCard attachment={{ kind: 'audio', url: '/voice.webm', title: 'private-name.webm' }} />,
    );
    expect(audio).toContain('Play audio');
    expect(audio).not.toContain('private-name');
    const gif = renderToStaticMarkup(
      <AttachmentCard attachment={{ kind: 'gif', url: '/animation.gif' }} />,
    );
    expect(gif).toContain('View GIF fullscreen');
  });
});

describe('moderation durations', () => {
  it('preserves action defaults and validates custom durations', () => {
    expect(getModerationDurationMinutes('mute', getDefaultModerationDuration('mute'))).toBe(30);
    expect(getModerationDurationMinutes('restrict', getDefaultModerationDuration('restrict'))).toBe(60);
    expect(getModerationDurationMinutes('restrict', {
      choice: 'custom', customAmount: '1', customUnit: 'minutes',
    })).toBeNull();
    expect(getModerationDurationMinutes('ban', getDefaultModerationDuration('ban'))).toBeNull();
  });
});
