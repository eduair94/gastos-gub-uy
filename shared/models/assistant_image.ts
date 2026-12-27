import { Schema } from "mongoose";
import type { Model } from "mongoose";
import { mongoose } from "../connection/database";

/** Una imagen que nombra una conversación guardada en la cuenta. Dura lo mismo que esa conversación. */
export interface IAssistantImage {
  userId: string;
  imageId: string;
  mime: string;
  data: Buffer;
  expiresAt: Date;
}

const AssistantImageSchema = new Schema<IAssistantImage>(
  {
    userId: { type: String, required: true },
    imageId: { type: String, required: true },
    mime: { type: String, required: true },
    data: { type: Buffer, required: true },
    expiresAt: { type: Date, required: true },
  },
  { collection: "assistant_images" }
);

AssistantImageSchema.index({ userId: 1, imageId: 1 }, { unique: true });
AssistantImageSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const AssistantImageModel: Model<IAssistantImage> =
  (mongoose.models.AssistantImage as Model<IAssistantImage>)
  || mongoose.model<IAssistantImage>("AssistantImage", AssistantImageSchema);
