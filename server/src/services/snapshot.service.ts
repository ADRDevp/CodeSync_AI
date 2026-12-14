import {
  createSessionSnapshot,
  findLatestSnapshotByRoomId,
} from '../repositories/snapshot.repository.js';

export async function getInitialRoomCode(roomId: string): Promise<string | null> {
  const latest = await findLatestSnapshotByRoomId(roomId);
  return latest ? latest.codeContent : null;
}

export async function saveRoomSnapshotIfChanged(
  roomId: string,
  codeContent: string,
  lastSavedCode: string,
): Promise<{ saved: boolean; codeContent: string }> {
  if (codeContent === lastSavedCode) {
    return { saved: false, codeContent: lastSavedCode };
  }

  await createSessionSnapshot({
    roomId,
    codeContent,
  });

  return { saved: true, codeContent };
}
