import { Schema } from "mongoose";
import type { Model } from "mongoose";
import { mongoose } from "../connection/database";
import { IUser } from "../types/monitor";

// Application user, keyed by Firebase `uid`. Firebase owns authentication;
// this doc is the system of record for everything else (prefs, watches count).
// Created/updated on session mint (upsert) in app/server/api/auth/session.
const UserSchema = new Schema<IUser>(
  {
    // Uniqueness is enforced by the indexes below (built by ensure-indexes);
    // no field-level `unique` to avoid mongoose's duplicate-index warning.
    uid: { type: String, required: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    emailVerified: { type: Boolean, default: false },
    // El enlace pendiente que confirma el correo. Se borra al confirmar.
    emailVerification: {
      type: new Schema(
        {
          token: { type: String, required: true },
          email: { type: String, required: true },
          // Los envíos del último día: ponen el tope diario.
          sentAt: { type: [Date], required: true },
          expiresAt: { type: Date, required: true },
        },
        { _id: false },
      ),
      default: undefined,
    },
    displayName: { type: String },
    photoURL: { type: String },
    // Firebase provider ids: 'password' | 'google.com' | 'emailLink'.
    providers: { type: [String], default: [] },
    role: { type: String, enum: ["user", "admin"], default: "user" },
    locale: { type: String, enum: ["es", "en"], default: "es" },
    status: { type: String, enum: ["active", "disabled"], default: "active" },
    notificationPrefs: {
      enabled: { type: Boolean, default: true },
      frequency: { type: String, enum: ["instant", "daily"], default: "instant" },
      // Per-channel opt-in. Absent on legacy users → resolveChannels() in
      // shared/alerts applies the default (email + inapp on).
      channels: {
        type: {
          email: { type: Boolean, default: true },
          push: { type: Boolean, default: false },
          telegram: { type: Boolean, default: false },
          inapp: { type: Boolean, default: true },
        },
        default: undefined,
      },
    },
    newsletter: {
      type: new Schema(
        {
          subscribed: { type: Boolean, required: true },
          subscribedAt: { type: Date },
          unsubscribedAt: { type: Date },
          source: { type: String, enum: ["registration", "login", "account"] },
          /**
           * Cadencia del envío. Ausente se lee como "daily".
           *
           * POR QUÉ EL DEFECTO ES DIARIO. La migración pasó a todos los suscriptos a cadencia
           * diaria por decisión de producto. Un documento sin el campo es uno que la migración
           * no alcanzó, y tiene que recibir lo mismo que sus pares.
           *
           * La salida existe y está en cada correo: `to=weekly` en /api/newsletter/frequency
           * baja la cadencia con un clic, sin login. Es la válvula que evita que el que se
           * molesta use el botón de spam, que castiga la entrega de todo el resto.
           */
          frequency: { type: String, enum: ["daily", "weekly"], default: "daily" },
          frequencyChangedAt: { type: Date },
        },
        { _id: false },
      ),
      default: undefined,
    },
    // Linked Telegram chat — written by the bot webhook on a valid /start token.
    telegram: {
      type: {
        chatId: { type: String, required: true },
        username: { type: String },
        linkedAt: { type: Date, required: true },
        active: { type: Boolean, default: true },
      },
      default: undefined,
    },
    // Opaque token for one-click List-Unsubscribe links. Unique so the
    // unsubscribe endpoint can resolve a user without exposing the uid.
    unsubscribeToken: { type: String, required: true },
    // Denormalized count, enforced against the free-tier cap on watch create.
    watchCount: { type: Number, default: 0 },
    lastLoginAt: { type: Date },
  },
  { timestamps: true, collection: "users" }
);

// Indexes are BUILT by scripts/ensure-indexes.ts (autoIndex is off globally).
// Declared here for documentation + so ensureIndexes can mirror them.
UserSchema.index({ uid: 1 }, { unique: true });
UserSchema.index({ email: 1 }, { unique: true });
UserSchema.index({ unsubscribeToken: 1 }, { unique: true });
UserSchema.index({ "newsletter.subscribed": 1, status: 1 });

export const UserModel: Model<IUser> =
  (mongoose.models.User as Model<IUser>) || mongoose.model<IUser>("User", UserSchema);
