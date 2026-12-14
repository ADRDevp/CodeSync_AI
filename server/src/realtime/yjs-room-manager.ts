import {
  DEFAULT_INTERVIEW_TYPE,
  DEFAULT_LANGUAGE,
  SUPPORTED_LANGUAGES,
  type InterviewType,
  type PresenceUser,
  type RoomStatus,
  type SupportedLanguage,
} from '@codesync/shared';
import {
  Awareness,
  applyAwarenessUpdate as applyYjsAwarenessUpdate,
  encodeAwarenessUpdate,
  removeAwarenessStates,
} from 'y-protocols/awareness';
import * as Y from 'yjs';
import { findRoomBySlug } from '../repositories/room.repository.js';
import { getInitialRoomCode, saveRoomSnapshotIfChanged } from '../services/snapshot.service.js';

const AUTO_SAVE_DEBOUNCE_MS = 10_000;
const MONACO_TEXT_KEY = 'monaco';

function isSupportedLanguage(value: string): value is SupportedLanguage {
  return (SUPPORTED_LANGUAGES as readonly string[]).includes(value);
}

interface ManagedRoom {
  roomId: string;
  slug: string;
  language: SupportedLanguage;
  interviewType: InterviewType;
  status: RoomStatus;
  doc: Y.Doc;
  awareness: Awareness;
  participants: Map<string, PresenceUser>;
  socketAwarenessClientIds: Map<string, Set<number>>;
  lastSavedCode: string;
  saveTimer: NodeJS.Timeout | null;
  isSaving: boolean;
  pendingSave: boolean;
  activeSavePromise: Promise<void> | null;
  initPromise: Promise<boolean>;
  destroyed: boolean;
}

export class YjsRoomManager {
  private readonly rooms = new Map<string, ManagedRoom>();

  private async getOrLoadRoom(slug: string): Promise<ManagedRoom | null> {
    const existing = this.rooms.get(slug);
    if (existing) {
      const initialized = await existing.initPromise;
      if (!initialized || existing.destroyed) {
        return null;
      }
      return existing;
    }

    const doc = new Y.Doc();
    const awareness = new Awareness(doc);

    const managed: ManagedRoom = {
      roomId: '',
      slug,
      language: DEFAULT_LANGUAGE,
      interviewType: DEFAULT_INTERVIEW_TYPE,
      status: 'ACTIVE',
      doc,
      awareness,
      participants: new Map(),
      socketAwarenessClientIds: new Map(),
      lastSavedCode: '',
      saveTimer: null,
      isSaving: false,
      pendingSave: false,
      activeSavePromise: null,
      initPromise: Promise.resolve(false),
      destroyed: false,
    };

    managed.initPromise = (async (): Promise<boolean> => {
      try {
        const dbRoom = await findRoomBySlug(slug);
        if (!dbRoom) {
          this.destroyRoomResources(managed);
          return false;
        }

        managed.roomId = dbRoom.id;
        managed.language = isSupportedLanguage(dbRoom.language)
          ? dbRoom.language
          : DEFAULT_LANGUAGE;
        managed.interviewType = dbRoom.interviewType;
        managed.status = dbRoom.status;

        const initialCode = await getInitialRoomCode(dbRoom.id);
        if (initialCode !== null) {
          const yText = managed.doc.getText(MONACO_TEXT_KEY);
          if (yText.length === 0 && initialCode.length > 0) {
            managed.doc.transact(() => {
              yText.insert(0, initialCode);
            }, 'snapshot-init');
          }
          managed.lastSavedCode = initialCode;
        }

        return true;
      } catch (error: unknown) {
        this.destroyRoomResources(managed);
        throw error;
      }
    })();

    this.rooms.set(slug, managed);

    const initialized = await managed.initPromise;
    if (!initialized) {
      return null;
    }
    return managed;
  }

  private destroyRoomResources(room: ManagedRoom): void {
    if (room.destroyed) {
      return;
    }
    room.destroyed = true;
    if (room.saveTimer) {
      clearTimeout(room.saveTimer);
      room.saveTimer = null;
    }
    this.rooms.delete(room.slug);
    room.awareness.destroy();
    room.doc.destroy();
  }

  private scheduleAutoSave(room: ManagedRoom): void {
    if (room.destroyed || room.status === 'FINISHED') {
      return;
    }

    if (room.saveTimer) {
      clearTimeout(room.saveTimer);
    }

    room.saveTimer = setTimeout(() => {
      room.saveTimer = null;
      void this.flushRoomSave(room).catch((error: unknown) => {
        console.error(`[AutoSave:${room.slug}] failed:`, error);
      });
    }, AUTO_SAVE_DEBOUNCE_MS);
  }

  private async flushRoomSave(room: ManagedRoom): Promise<void> {
    if (room.saveTimer) {
      clearTimeout(room.saveTimer);
      room.saveTimer = null;
    }

    if (room.isSaving) {
      room.pendingSave = true;
      if (room.activeSavePromise) {
        await room.activeSavePromise;
      }
      return;
    }

    if (!room.roomId) {
      return;
    }

    room.isSaving = true;
    const saveTask = (async () => {
      try {
        do {
          room.pendingSave = false;
          const currentCode = room.doc.getText(MONACO_TEXT_KEY).toJSON();
          const result = await saveRoomSnapshotIfChanged(
            room.roomId,
            currentCode,
            room.lastSavedCode,
          );
          room.lastSavedCode = result.codeContent;
        } while (room.pendingSave);
      } finally {
        room.isSaving = false;
        room.activeSavePromise = null;
      }
    })();

    room.activeSavePromise = saveTask;
    await saveTask;
  }

  private getUniqueUsers(room: ManagedRoom): PresenceUser[] {
    const uniqueByUserId = new Map<string, PresenceUser>();
    for (const participant of room.participants.values()) {
      if (!uniqueByUserId.has(participant.id)) {
        uniqueByUserId.set(participant.id, participant);
      }
    }
    return Array.from(uniqueByUserId.values());
  }

  async joinRoom(
    slug: string,
    socketId: string,
    user: PresenceUser,
  ): Promise<{
    language: SupportedLanguage;
    interviewType: InterviewType;
    status: RoomStatus;
    users: PresenceUser[];
    yjsState: Uint8Array;
    awarenessState: Uint8Array | null;
  } | null> {
    const room = await this.getOrLoadRoom(slug);
    if (!room) {
      return null;
    }

    room.participants.set(socketId, user);
    if (!room.socketAwarenessClientIds.has(socketId)) {
      room.socketAwarenessClientIds.set(socketId, new Set());
    }

    const yjsState = Y.encodeStateAsUpdate(room.doc);
    const awarenessClients = Array.from(room.awareness.getStates().keys());
    const awarenessState =
      awarenessClients.length > 0 ? encodeAwarenessUpdate(room.awareness, awarenessClients) : null;

    return {
      language: room.language,
      interviewType: room.interviewType,
      status: room.status,
      users: this.getUniqueUsers(room),
      yjsState,
      awarenessState,
    };
  }

  async applyClientUpdate(
    slug: string,
    update: Uint8Array,
    socketId: string,
  ): Promise<{ accepted: boolean; reason?: string }> {
    const room = this.rooms.get(slug);
    if (!room || room.destroyed) {
      return { accepted: false, reason: 'Room session is not active' };
    }

    await room.initPromise;
    if (room.destroyed) {
      return { accepted: false, reason: 'Room session is closed' };
    }

    if (room.status === 'FINISHED') {
      return { accepted: false, reason: 'Room is finished and read-only' };
    }

    if (!room.participants.has(socketId)) {
      return { accepted: false, reason: 'Socket has not joined this room' };
    }

    Y.applyUpdate(room.doc, update, socketId);
    this.scheduleAutoSave(room);
    return { accepted: true };
  }

  applyAwarenessUpdate(slug: string, update: Uint8Array, socketId: string): boolean {
    const room = this.rooms.get(slug);
    if (!room || room.destroyed || !room.participants.has(socketId)) {
      return false;
    }

    const trackedIds = room.socketAwarenessClientIds.get(socketId) ?? new Set<number>();
    room.socketAwarenessClientIds.set(socketId, trackedIds);

    const handleAwarenessChange = (
      changed: { added: number[]; updated: number[]; removed: number[] },
      origin: unknown,
    ): void => {
      if (origin !== socketId) {
        return;
      }
      for (const clientId of changed.added) {
        trackedIds.add(clientId);
      }
      for (const clientId of changed.updated) {
        trackedIds.add(clientId);
      }
      for (const clientId of changed.removed) {
        trackedIds.delete(clientId);
      }
    };

    room.awareness.on('update', handleAwarenessChange);
    try {
      applyYjsAwarenessUpdate(room.awareness, update, socketId);
    } finally {
      room.awareness.off('update', handleAwarenessChange);
    }

    return true;
  }

  updateLanguage(slug: string, language: SupportedLanguage): boolean {
    const room = this.rooms.get(slug);
    if (!room || room.destroyed || room.status === 'FINISHED') {
      return false;
    }
    room.language = language;
    return true;
  }

  getRoomStatus(slug: string): RoomStatus | null {
    const room = this.rooms.get(slug);
    if (!room || room.destroyed) {
      return null;
    }
    return room.status;
  }

  isParticipant(slug: string, socketId: string): boolean {
    const room = this.rooms.get(slug);
    return Boolean(room && !room.destroyed && room.participants.has(socketId));
  }

  getSocketIdsForUserInRoom(slug: string, userId: string): string[] {
    const room = this.rooms.get(slug);
    if (!room || room.destroyed) {
      return [];
    }

    const matchingSocketIds: string[] = [];
    for (const [socketId, participant] of room.participants.entries()) {
      if (participant.id === userId) {
        matchingSocketIds.push(socketId);
      }
    }
    return matchingSocketIds;
  }

  async leaveRoom(
    slug: string,
    socketId: string,
  ): Promise<{ users: PresenceUser[]; awarenessRemovalUpdate: Uint8Array | null } | null> {
    const room = this.rooms.get(slug);
    if (!room || room.destroyed || !room.participants.has(socketId)) {
      return null;
    }

    room.participants.delete(socketId);

    const clientIds = Array.from(room.socketAwarenessClientIds.get(socketId) ?? []);
    room.socketAwarenessClientIds.delete(socketId);

    let awarenessRemovalUpdate: Uint8Array | null = null;
    if (clientIds.length > 0) {
      removeAwarenessStates(room.awareness, clientIds, 'server-disconnect');
      awarenessRemovalUpdate = encodeAwarenessUpdate(room.awareness, clientIds);
    }

    const users = this.getUniqueUsers(room);

    if (room.participants.size === 0) {
      try {
        await this.flushRoomSave(room);
      } catch (error: unknown) {
        console.error(`[RoomCleanup:${room.slug}] flush error:`, error);
      }
      if (room.participants.size === 0) {
        this.destroyRoomResources(room);
      }
    }

    return { users, awarenessRemovalUpdate };
  }

  async removeSocketFromAllRooms(socketId: string): Promise<
    Array<{
      slug: string;
      users: PresenceUser[];
      awarenessRemovalUpdate: Uint8Array | null;
    }>
  > {
    const slugs = Array.from(this.rooms.keys());
    const results: Array<{
      slug: string;
      users: PresenceUser[];
      awarenessRemovalUpdate: Uint8Array | null;
    }> = [];

    for (const slug of slugs) {
      const leaveResult = await this.leaveRoom(slug, socketId);
      if (leaveResult) {
        results.push({
          slug,
          users: leaveResult.users,
          awarenessRemovalUpdate: leaveResult.awarenessRemovalUpdate,
        });
      }
    }

    return results;
  }

  async flushRoomSnapshot(slug: string): Promise<string | null> {
    const room = this.rooms.get(slug);
    if (!room || room.destroyed) {
      return null;
    }

    const initialized = await room.initPromise;
    if (!initialized || room.destroyed) {
      return null;
    }

    await this.flushRoomSave(room);
    return room.doc.getText(MONACO_TEXT_KEY).toJSON();
  }

  async markFinishedAndFlush(slug: string): Promise<void> {
    const room = this.rooms.get(slug);
    if (!room || room.destroyed) {
      return;
    }

    await room.initPromise;
    if (room.destroyed) {
      return;
    }

    room.status = 'FINISHED';
    await this.flushRoomSave(room);
  }

  async flushAllAndDestroy(): Promise<void> {
    const activeRooms = Array.from(this.rooms.values());
    await Promise.all(
      activeRooms.map(async (room) => {
        try {
          await this.flushRoomSave(room);
        } catch (error: unknown) {
          console.error(`[ShutdownFlush:${room.slug}] error:`, error);
        } finally {
          this.destroyRoomResources(room);
        }
      }),
    );
  }
}

export const yjsRoomManager = new YjsRoomManager();
