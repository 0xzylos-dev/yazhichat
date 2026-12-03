import type { Server } from 'socket.io';
import { publicRoom } from './realtime/publicRoom.js';
import { dataStore } from './store/dataStore.js';
import {
  deleteStoredProfileAvatar,
  deleteStoredProfileBackground,
  deleteStoredProfileBgm,
  isProfileBackgroundMimeType,
  isProfileBgmMimeType,
  isPublicImageMimeType,
} from './storage/mediaStorage.js';

export async function finalizeUserAccountDeletion(
  userId: string,
  io: Server,
): Promise<boolean> {
  const user = dataStore.getUserById(userId);
  if (
    !user?.deletionScheduledAt ||
    Date.parse(user.deletionScheduledAt) > Date.now()
  ) {
    return false;
  }

  const ownedBackgrounds = dataStore.listOwnerMediaMetadata(
    userId,
    'profile_background',
  );
  const ownedBgm = dataStore.listOwnerMediaMetadata(userId, 'bgm');
  const ownedAvatars = dataStore.listOwnerMediaMetadata(userId, 'avatar');

  for (const media of ownedBackgrounds) {
    if (media.mimeType && isProfileBackgroundMimeType(media.mimeType)) {
      await deleteStoredProfileBackground(
        media.id,
        media.objectKey,
        media.mimeType,
      );
    }
  }
  for (const media of ownedBgm) {
    if (media.mimeType && isProfileBgmMimeType(media.mimeType)) {
      await deleteStoredProfileBgm(media.id, media.objectKey, media.mimeType);
    }
  }
  for (const media of ownedAvatars) {
    if (media.mimeType && isPublicImageMimeType(media.mimeType)) {
      await deleteStoredProfileAvatar(
        media.id,
        media.objectKey,
        media.mimeType,
      );
    }
  }

  const deleted = await dataStore.deleteUserAccount(userId);
  if (!deleted) return false;

  const removedMessageIds = publicRoom.deleteMessagesByUser(userId);
  for (const messageId of removedMessageIds) {
    io.to('public').emit('public:message_deleted', { messageId });
  }
  io.in(`user:${userId}`).disconnectSockets(true);
  return true;
}
