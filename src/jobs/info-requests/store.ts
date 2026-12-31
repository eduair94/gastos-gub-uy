/** `RequestStore` sobre la colección `info_requests`. */
import type { IInfoRequest } from "../../../shared/models/info_request";
import { explainsPrice } from "../../../shared/info-requests/reply";
import { REPLIED_STATUSES } from "../../../shared/info-requests/state";
import { AnomalyModel } from "../../../shared/models";
import { InfoRequestModel, patchUpdate, updateInfoRequest } from "../../../shared/models/info_request";
import type { RequestStore, StoredRequest } from "./run";

type Row = IInfoRequest & { _id: unknown };
const stored = ({ _id, ...r }: Row): StoredRequest => ({ ...r, id: String(_id) });

async function list(filter: Record<string, unknown>): Promise<StoredRequest[]> {
  const rows = await InfoRequestModel.find(filter).sort({ createdAt: 1 }).lean() as unknown as Row[];
  return rows.map(stored);
}

export const infoRequestStore: RequestStore = {
  async prior() {
    return await InfoRequestModel.find({}, { _id: 0, authorityKey: 1, status: 1, createdAt: 1, notifiedAt: 1, sentAt: 1 }).lean();
  },
  async asked(compraIds) {
    const taken: string[] = await InfoRequestModel.distinct("purchases.compraId", { "purchases.compraId": { $in: compraIds } });
    return new Set(taken);
  },
  async insert(request) {
    try {
      await InfoRequestModel.create(request);
      return true;
    }
    catch (err) {
      if ((err as { code?: number }).code === 11000) return false;
      throw err;
    }
  },
  unnotified: () => list({ status: "scheduled", notifiedAt: null }),
  noticesDue: () => list({ noticeDue: { $ne: null } }),
  due: now => list({ status: "scheduled", sendAfter: { $lte: now } }),
  stale: before => list({ status: "sending", sendingAt: { $lt: before } }),
  pastDue: today => list({ status: "sent", dueAt: { $lt: today }, noteHeldAt: null, expiredAt: null }),
  async publish(id, now) {
    const result = await InfoRequestModel.updateOne(
      { _id: id, status: "sent", noteHeldAt: null, noteAfter: { $lte: now } },
      { $set: { status: "overdue", noteAt: now, noticeDue: "published" } },
    );
    return result.matchedCount === 1;
  },
  watching: today => list({ $or: [
    { status: "sent", dueAt: { $gte: today } },
    { status: "overdue", noteAt: { $ne: null }, noteHeldAt: null },
  ] }),
  awaiting: since => list({ status: { $in: ["sent", "overdue", ...REPLIED_STATUSES] }, sentAt: { $gte: since } }),
  replied: () => list({ "replies.0": { $exists: true } }),
  async addReply(r, reply, patch) {
    const result = await InfoRequestModel.updateOne(
      { "_id": r.id, "status": r.status, "dueAt": r.dueAt ?? null, "replies.at": { $ne: reply.at } },
      { ...patchUpdate(patch), $push: { replies: reply } },
    );
    return result.modifiedCount === 1;
  },
  async siblingReplies(r) {
    const rows = await list({ "_id": { $ne: r.id }, "authorityKey": r.authorityKey, "replies.0": { $exists: true } });
    return rows.flatMap(x => (x.replies ?? []).map(({ from, at }) => ({ from, at })));
  },
  async announceReply(id, at, notifiedAt, visibleAt) {
    await InfoRequestModel.updateOne(
      { "_id": id, "replies.at": at },
      { $set: { "replies.$.notifiedAt": notifiedAt, ...(visibleAt ? { "replies.$.visibleAt": visibleAt } : {}) } },
    );
  },
  async markAnomalies(findings) {
    const versions = findings.map(f => f.anomalyId);
    await AnomalyModel.updateMany({ "officialReply.requestId": { $exists: true }, "dataVersion": { $nin: versions } }, { $unset: { officialReply: "" } });
    if (!findings.length) return 0;
    const result = await AnomalyModel.bulkWrite(findings.map(f => ({
      updateOne: {
        filter: { releaseId: f.releaseId, dataVersion: f.anomalyId },
        update: { $set: { officialReply: { cause: f.cause, explains: explainsPrice(f.cause), quote: f.quote, at: f.at, requestId: f.requestId } } },
      },
    })));
    return result.matchedCount;
  },
  update: updateInfoRequest,
};
