import { randomUUID } from 'node:crypto';
import type { StaffRoomMessage } from '../domain/types.js';

export const MAX_STAFF_ROOM_MESSAGES = 500;

export class StaffRoomState {
  private messages: StaffRoomMessage[] = [];

  getMessages(): StaffRoomMessage[] {
    return this.messages;
  }

  appendMessage(input: Omit<StaffRoomMessage, 'id' | 'createdAt'>) {
    const message: StaffRoomMessage = {
      id: `staff_${randomUUID()}`,
      ...input,
      createdAt: new Date().toISOString(),
    };
    this.messages.push(message);
    if (this.messages.length > MAX_STAFF_ROOM_MESSAGES) this.messages.shift();
    return message;
  }
}

export const staffRoom = new StaffRoomState();
