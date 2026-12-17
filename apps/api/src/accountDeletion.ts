import type { Server } from 'socket.io';
import { publicRoom } from './realtime/publicRoom.js';
import { dataStore } from './store/dataStore.js';
import {
  deleteStoredProfileAvatar,
  deleteStoredProfileBackground,
  deleteStoredProfileBgm,
  deletePrivateStaffApplicationAudio,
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
  const conversations = dataStore.listConversationsForUser(userId);
  const friendRequests = dataStore.listFriendRequests(userId);
  const friends = dataStore.listFriends(userId);
  const applications = dataStore
    .listStaffApplicationSubmissions()
    .filter((application) => application.userId === userId);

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
  for (const application of applications) {
    if (!isProfileBgmMimeType(application.mimeType)) {
      throw new Error(
        `Staff application ${application.id} has an invalid audio type`,
      );
    }
    await deletePrivateStaffApplicationAudio(
      application.audioId,
      application.audioKey,
      application.mimeType,
    );
  }

  const deleted = await dataStore.deleteUserAccount(userId);
  if (!deleted) return false;

  for (const conversation of conversations) {
    const recipientId = conversation.peer.id;
    if (!dataStore.getUserById(recipientId)) continue;
    io.to(`user:${recipientId}`).emit('pm:conversation_deleted', {
      peerId: userId,
      deletedBy: userId,
      totalUnread: dataStore.getTotalUnreadPmCount(recipientId),
    });
  }
  const affectedFriendIds = new Set([
    ...friends.map((friend) => friend.id),
    ...friendRequests.incoming.map((request) => request.requesterId),
    ...friendRequests.outgoing.map((request) => request.recipientId),
  ]);
  for (const friendId of affectedFriendIds) {
    if (dataStore.getUserById(friendId)) {
      io.to(`user:${friendId}`).emit('friends:updated');
    }
  }
  for (const reviewer of dataStore.listUsers()) {
    if (reviewer.role === 'OWNER' || reviewer.role === 'ADMIN') {
      io.to(`user:${reviewer.id}`).emit(
        'female-verification:submissions-updated',
      );
      io.to(`user:${reviewer.id}`).emit(
        'staff-application:submissions-updated',
      );
      io.to(`user:${reviewer.id}`).emit('support-query:inbox_updated');
    }
  }

  const removedMessageIds = publicRoom.deleteMessagesByUser(userId);
  for (const messageId of removedMessageIds) {
    io.to('public').emit('public:message_deleted', { messageId });
  }
  io.to(`user:${userId}`).emit('account:deleted');
  io.in(`user:${userId}`).disconnectSockets(true);
  return true;
}
