import { exec, spawn } from "child_process";
import path from "path";
import express from "express";
import cron from "node-cron";
import { promisify } from "util";
// Load .env as early as possible so process.env values are available
import dotenv from "dotenv";
dotenv.config({ quiet: true });

import { disableCoreDumps } from "../shared/utils/core-dumps";
import { markFinished, markStarted, wasInterrupted } from "./jobs/lib/cron-run";
import { DatabaseService } from "./services/database-service";
import { alertJobFailure } from "./services/job-alert";
import { Logger } from "./services/logger-service";
import { ReleaseUploaderNew } from "./uploaders/release-uploader-new";

const execAsync = promisify(exec);

/** El nombre de la analítica en `cron_runs`. */
const ANALYTICS_RUN = "analytics";
/** Espera tras arrancar: varios deploys seguidos no lanzan una corrida cada uno. */
const RESUME_DELAY_MS = 60_000;
const RESUME_ATTEMPTS = 30;

interface CronJobStatus {
  lastRun: Date | null;
  nextRun: Date | null;
  status: "idle" | "running" | "error";
  lastError: string | null;
  successfulRuns: number;
  failedRuns: number;
}

const freshStatus = (): CronJobStatus => ({
  lastRun: null,
  nextRun: null,
  status: "idle",
  lastError: null,
  successfulRuns: 0,
  failedRuns: 0,
});

class CronServer {
  private app: express.Application;
  private logger: Logger;
  private databaseService: DatabaseService;
  private mongoUri: string;
  private jobStatus: CronJobStatus;
  private isJobRunning: boolean = false;
  private reconcileStatus: CronJobStatus;
  private isReconcileRunning: boolean = false;
  private readonly reconcileMonthsBack: number = 5;
  private analyticsStatus: CronJobStatus;
  private isAnalyticsRunning: boolean = false;
  private anomalyStatus: CronJobStatus;
  private isAnomalyRunning: boolean = false;
  // Bounded AI anomaly queue. Separate from the detector so transient Gemini
  // failures retry hourly and recent medium/low flags do not wait for a new
  // nightly detection pass.
  private anomalyAiStatus: CronJobStatus;
  private isAnomalyAiRunning: boolean = false;
  // Monitor de Llamados jobs. Independent of the release writers/aggregations
  // above (they read `releases` and write open_calls/notifications), so they use
  // their own guards rather than busyWith().
  private openCallsStatus: CronJobStatus;
  private isOpenCallsRunning: boolean = false;
  private remindersStatus: CronJobStatus;
  private isRemindersRunning: boolean = false;
  private isInfoRequestsRunning: boolean = false;
  private digestStatus: CronJobStatus;
  private isDigestRunning: boolean = false;
  // Weekly public blog issue + subscribed-user email/Web Push delivery.
  private newsletterStatus: CronJobStatus;
  private isNewsletterRunning: boolean = false;
  // SICE catalog import — independent (writes its own sice_catalog/sice_rubro).
  private catalogStatus: CronJobStatus;
  private isCatalogRunning: boolean = false;
  // Provider × unexplained-anomaly cross-reference — independent (reads anomalies + supplier_patterns,
  // writes its own provider_anomaly_stats/summary). Runs after the anomaly detector + AI triage.
  private crossProviderStatus: CronJobStatus;
  private isCrossProviderRunning: boolean = false;
  // Provider × data-load-error cross-reference — independent (reads anomalies + supplier_patterns,
  // writes its own provider_load_error_stats/summary). The load-error sibling of the cross-provider
  // job; runs right after it, once the AI triage has written fresh aiVerdict categories.
  private loadErrorProviderStatus: CronJobStatus;
  private isLoadErrorProviderRunning: boolean = false;
  // Organism-group spending rollups — independent (reads releases, writes its own
  // organism_group_stats). Weekly; feeds /analytics/organismos + /analytics/intendencias.
  private organismGroupStatus: CronJobStatus;
  private isOrganismGroupRunning: boolean = false;
  // Product-variant distributions — independent (reads anomalies + releases + scrapes the
  // gov características, writes its own product_variants). Weekly; feeds the product page's
  // "¿varía el producto?" panel for the unexplained-anomaly codes.
  private productVariantsStatus: CronJobStatus;
  private isProductVariantsRunning: boolean = false;

  // Spending-topic rollups (topic_spending/topic_contracts). Weekly; writes only its
  // own collections, so it has an independent guard and never consults busyWith().
  private topicSpendingStatus: CronJobStatus;
  private isTopicSpendingRunning: boolean = false;
  // Webhook delivery — independent (reads open_calls/anomalies/releases + webhook_*,
  // writes its own webhook_deliveries), so it never consults busyWith(). Runs every
  // few minutes: enqueue deliveries for newly-seen events, then drain the outbox.
  private webhooksStatus: CronJobStatus;
  private isWebhooksRunning: boolean = false;
  private isSettleDonationsRunning: boolean = false;
  // Tender-forecast recurrence rollup — independent (full-collection scan of releases,
  // writes its own tender_forecast collection). Monthly; derived and descriptive only
  // (no pre-publication signal exists in the feed).
  private tenderForecastStatus: CronJobStatus;
  private isTenderForecastRunning: boolean = false;
  // AI pliego summaries — independent (reads open_calls, writes their aiSummary).
  // Self-paced under the free-tier per-model RPM ceiling; a slow (rate-limited)
  // run must not overlap the next, hence its own guard.
  private isPliegoSummaryRunning: boolean = false;
  // Nota diaria: mide el corpus, escribe con el modelo, verifica y publica. Comparte la cuota
  // de modelos con la triage de anomalías y con los resúmenes de pliego, así que consulta esas
  // guardas antes de arrancar. Escribe sólo su propia colección daily_investigations.
  private dailyInvestigationStatus: CronJobStatus;
  private isDailyInvestigationRunning: boolean = false;
  // Edición diaria del newsletter. Corre DESPUÉS de la nota: sin nota publicada no manda nada.
  private dailyNewsletterStatus: CronJobStatus;
  private isDailyNewsletterRunning: boolean = false;
  /** La primera pasada de compras del portal dura varias noches. Una no puede pisar a la siguiente. */
  private isPortalSyncRunning: boolean = false;

  constructor() {
    this.app = express();
    this.logger = new Logger();
    this.databaseService = new DatabaseService();
    this.mongoUri = process.env.MONGODB_URI || "mongodb://localhost:27017/gastos_gub";

    this.jobStatus = freshStatus();
    this.reconcileStatus = freshStatus();
    this.analyticsStatus = freshStatus();
    this.anomalyStatus = freshStatus();
    this.anomalyAiStatus = freshStatus();
    this.openCallsStatus = freshStatus();
    this.remindersStatus = freshStatus();
    this.digestStatus = freshStatus();
    this.newsletterStatus = freshStatus();
    this.catalogStatus = freshStatus();
    this.crossProviderStatus = freshStatus();
    this.loadErrorProviderStatus = freshStatus();
    this.organismGroupStatus = freshStatus();
    this.productVariantsStatus = freshStatus();
    this.topicSpendingStatus = freshStatus();
    this.webhooksStatus = freshStatus();
    this.tenderForecastStatus = freshStatus();
    this.dailyInvestigationStatus = freshStatus();
    this.dailyNewsletterStatus = freshStatus();

    this.setupMiddleware();
    this.setupRoutes();
    this.setupCronJob();
  }

  /**
   * Names whichever job currently holds the box, or null when idle.
   *
   * All five jobs are mutually exclusive, and this is the single place that decides it. Each guard
   * used to be hand-written at its own call site and every one checked a different subset: ingest
   * never looked at reconcile, analytics never looked at reconcile, and the HTTP reconcile trigger
   * checked neither of the other two. Ingest and reconcile both WRITE releases; analytics and the
   * detector run multi-minute aggregations over them. Overlap risks writer-vs-writer conflict on the
   * same releases and, at best, wastes a shared 6-core box on jobs that are individually infrequent.
   *
   * Serialising costs almost nothing: the schedules are already staggered (:05 hourly ingest at ~6s,
   * :30 six-hourly analytics at ~7min, 04:15 daily detector at ~50s, Sunday 02:00 reconcile), so
   * this only bites on manual triggers or an unusually long run — where skipping is the right call.
   *
   * NOTE: these are in-process booleans, not a durable lock. A pm2 restart forgets them while a
   * spawned child keeps running, so a job triggered right after a restart could still overlap an
   * orphan. A collection-based lock would close that; it has not been needed yet.
   */
  private busyWith(): string | null {
    if (this.isJobRunning) return "ingest";
    if (this.isReconcileRunning) return "reconciliation";
    if (this.isAnalyticsRunning) return "analytics refresh";
    if (this.isAnomalyRunning) return "anomaly detection";
    if (this.isAnomalyAiRunning) return "anomaly AI triage";
    return null;
  }

  /**
   * Runs one of the analytics jobs as a detached child process.
   *
   * These aggregate over ~2.2M releases, while this server is started by pm2 with
   * `--max-old-space-size=512` (see cronserver.config.js). Running them in-process would either OOM
   * or take the ingest scheduler down with them. A child gets its own, larger heap and its failure
   * is just a non-zero exit code here.
   */
  private runJobProcess(script: string, args: string[] = []): Promise<string> {
    // Under pm2 this file is dist/src/cronserver.js and siblings are compiled; under `tsx` it is
    // still TypeScript. Pick the interpreter that matches whichever one is executing.
    //
    // `script` is a path relative to src/ without extension, e.g. "jobs/refresh-analytics" or
    // "populate-filters".
    const isTs = __filename.endsWith(".ts");
    const jobPath = path.join(__dirname, `${script}.${isTs ? "ts" : "js"}`);
    const command = isTs ? "npx" : process.execPath;
    const argv = isTs
      ? ["tsx", jobPath, ...args]
      : ["--max-old-space-size=2048", jobPath, ...args];

    return new Promise<string>((resolve, reject) => {
      this.logger.info(`Spawning job: ${script} ${args.join(" ")}`);
      const child = spawn(command, argv, {
        cwd: path.resolve(__dirname, isTs ? ".." : "../.."),
        env: process.env,
        stdio: ["ignore", "pipe", "pipe"],
      });

      // Accumulate stdout so a caller can inspect a job's machine-readable summary line
      // (e.g. reconcile's `RECONCILE_SUMMARY corrected=<n>`), while still streaming to the log.
      let stdout = "";
      child.stdout?.on("data", (d) => {
        const s = String(d);
        stdout += s;
        this.logger.info(`[${script}] ${s.trimEnd()}`);
      });
      let stderr = "";
      child.stderr?.on("data", (d) => {
        stderr = (stderr + String(d)).slice(-8000);
        this.logger.warn(`[${script}] ${String(d).trimEnd()}`);
      });

      child.on("error", reject);
      child.on("close", (code) => {
        if (code === 0) {
          resolve(stdout);
          return;
        }
        // Sin código, a la tarea la cortó una señal: es un deploy, no una falla.
        if (code !== null && !isTs) void alertJobFailure(script, code, stderr);
        reject(new Error(`${script} exited with code ${code}`));
      });
    });
  }

  /**
   * After an amendment reconcile, refresh the precomputed rollups whose own cron would
   * otherwise leave them stale until it next fires.
   *
   * The reconcile rewrites base award `amount`s in place, so every consumer that filters
   * `tag:'award'` immediately sees the corrected figure — including the live-aggregation
   * endpoints and the 6-hourly analytics rebuild (dashboard_metrics / spending_trends /
   * top_entities / category_distribution / product_analytics), which self-heal within one
   * cycle. The one exception is `organism_group_stats` (feeds /analytics/intendencias +
   * /analytics/organismos): its refresh runs WEEKLY, so a correction to an Intendencia
   * award would sit uncorrected on that flagship page for days. Nudge it here, but only
   * when corrections were actually applied — a no-op reconcile must not trigger an ~75s
   * full-collection aggregation every hour.
   */
  private async refreshRollupsAfterReconcile(reconcileStdout: string): Promise<void> {
    const match = reconcileStdout.match(/RECONCILE_SUMMARY corrected=(\d+)/);
    const corrected = match ? parseInt(match[1], 10) : 0;
    if (!corrected) {
      this.logger.info("Amendment reconcile applied no corrections; precomputed rollups already current.");
      return;
    }
    this.logger.info(
      `Amendment reconcile corrected ${corrected} release(s) — refreshing organism-group rollups so /analytics/intendencias + /analytics/organismos reflect the adjusted amounts (their own cron is weekly).`
    );
    await this.runOrganismGroupJob().catch((error) =>
      this.logger.error("Post-reconcile organism-group refresh failed (correction still applied):", error)
    );
  }

  private setupMiddleware(): void {
    this.app.use(express.json());
    this.app.use((req, _res, next) => {
      this.logger.info(`${req.method} ${req.path} - ${req.ip}`);
      next();
    });
  }

  private setupRoutes(): void {
    // Health endpoint with comprehensive checks
    this.app.get("/health", async (_req, res) => {
      try {
        const healthData = await this.performHealthCheck();
        res.json(healthData);
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        this.logger.error("Health check failed:", errorMessage);
        res.status(500).json({
          status: "unhealthy",
          error: errorMessage,
          timestamp: new Date().toISOString(),
        });
      }
    });

    // Cronjob status endpoint
    this.app.get("/cron/status", (_req, res) => {
      const nextRunTime = this.getNextRunTime();
      res.json({
        ...this.jobStatus,
        nextRun: nextRunTime,
        isRunning: this.isJobRunning,
      });
    });

    // Manual trigger endpoint for testing (POST)
    this.app.post("/cron/trigger", async (_req, res) => {
      const busy = this.busyWith();
      if (busy) {
        res.status(409).json({
          error: `Cannot start ingest - ${busy} is running`,
          status: this.jobStatus,
        });
        return;
      }

      try {
        this.logger.info("Manual cronjob trigger initiated (POST)");
        // Don't await this to avoid request timeout
        this.runDailyUploadJob().catch((error) => {
          this.logger.error("Manual trigger failed:", error);
        });

        res.json({
          message: "Cronjob triggered manually",
          timestamp: new Date().toISOString(),
        });
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        res.status(500).json({
          error: errorMessage,
          timestamp: new Date().toISOString(),
        });
      }
    });

    // Manual trigger endpoint for testing (GET)
    this.app.get("/cron/trigger", async (_req, res) => {
      const busy = this.busyWith();
      if (busy) {
        res.status(409).json({
          error: `Cannot start ingest - ${busy} is running`,
          status: this.jobStatus,
        });
        return;
      }

      try {
        this.logger.info("Manual cronjob trigger initiated (GET)");
        // Don't await this to avoid request timeout
        this.runDailyUploadJob().catch((error) => {
          this.logger.error("Manual trigger failed:", error);
        });

        res.json({
          message: "Cronjob triggered manually",
          timestamp: new Date().toISOString(),
        });
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        res.status(500).json({
          error: errorMessage,
          timestamp: new Date().toISOString(),
        });
      }
    });

    // Reconciliation status endpoint
    this.app.get("/cron/reconcile/status", (_req, res) => {
      res.json({
        ...this.reconcileStatus,
        isRunning: this.isReconcileRunning,
        monthsBack: this.reconcileMonthsBack,
      });
    });

    // Manual reconciliation trigger (GET/POST) - re-checks non-final releases from the last N months
    const triggerReconcile = (_req: express.Request, res: express.Response): void => {
      const busy = this.busyWith();
      if (busy) {
        res.status(409).json({
          error: `Cannot start reconciliation - ${busy} is running`,
          status: this.reconcileStatus,
        });
        return;
      }

      this.logger.info("Manual reconciliation trigger initiated");
      // Don't await to avoid request timeout
      this.runReconcileJob().catch((error) => {
        this.logger.error("Manual reconcile trigger failed:", error);
      });

      res.json({
        message: "Reconciliation job triggered manually",
        monthsBack: this.reconcileMonthsBack,
        timestamp: new Date().toISOString(),
      });
    };
    this.app.post("/cron/reconcile", triggerReconcile);
    this.app.get("/cron/reconcile", triggerReconcile);

    // Analytics refresh: status + manual trigger
    this.app.get("/cron/analytics/status", (_req, res) => {
      res.json({ ...this.analyticsStatus, isRunning: this.isAnalyticsRunning });
    });

    const triggerAnalytics = (_req: express.Request, res: express.Response): void => {
      const busy = this.busyWith();
      if (busy) {
        res.status(409).json({ error: `Cannot start analytics refresh - ${busy} is running`, status: this.analyticsStatus });
        return;
      }
      this.logger.info("Manual analytics refresh trigger initiated");
      this.runAnalyticsJob().catch((error) => {
        this.logger.error("Manual analytics trigger failed:", error);
      });
      res.json({ message: "Analytics refresh triggered manually", timestamp: new Date().toISOString() });
    };
    this.app.post("/cron/analytics", triggerAnalytics);
    this.app.get("/cron/analytics", triggerAnalytics);

    // Anomaly detection: status + manual trigger
    this.app.get("/cron/anomalies/status", (_req, res) => {
      res.json({ ...this.anomalyStatus, isRunning: this.isAnomalyRunning });
    });

    const triggerAnomalies = (_req: express.Request, res: express.Response): void => {
      const busy = this.busyWith();
      if (busy) {
        res.status(409).json({ error: `Cannot start anomaly detection - ${busy} is running`, status: this.anomalyStatus });
        return;
      }
      this.logger.info("Manual anomaly detection trigger initiated");
      this.runAnomalyJob().catch((error) => {
        this.logger.error("Manual anomaly trigger failed:", error);
      });
      res.json({ message: "Anomaly detection triggered manually", timestamp: new Date().toISOString() });
    };
    this.app.post("/cron/anomalies", triggerAnomalies);
    this.app.get("/cron/anomalies", triggerAnomalies);

    // AI anomaly triage: status + bounded manual retry/backfill trigger.
    this.app.get("/cron/anomaly-ai/status", (_req, res) => {
      res.json({ ...this.anomalyAiStatus, isRunning: this.isAnomalyAiRunning });
    });
    const triggerAnomalyAi = (_req: express.Request, res: express.Response): void => {
      if (this.isAnomalyAiRunning) {
        res.status(409).json({ error: "AI anomaly triage already running", status: this.anomalyAiStatus });
        return;
      }
      const busy = this.busyWith();
      if (busy || this.isPliegoSummaryRunning) {
        res.status(409).json({
          error: `Cannot start AI anomaly triage - ${busy ?? "pliego AI"} is running`,
          status: this.anomalyAiStatus,
        });
        return;
      }
      this.logger.info("Manual AI anomaly triage trigger initiated");
      this.runRecentAnomalyAiBatch(true).catch((error) => {
        this.logger.error("Manual AI anomaly triage trigger failed:", error);
      });
      res.json({ message: "Recent AI anomaly triage triggered manually", timestamp: new Date().toISOString() });
    };
    this.app.post("/cron/anomaly-ai", triggerAnomalyAi);
    this.app.get("/cron/anomaly-ai", triggerAnomalyAi);

    // Provider × unexplained-anomaly cross-reference: status + manual trigger. Independent guard
    // (does not touch releases), so it never consults busyWith().
    this.app.get("/cron/cross-provider/status", (_req, res) => {
      res.json({ ...this.crossProviderStatus, isRunning: this.isCrossProviderRunning });
    });
    const triggerCrossProvider = (_req: express.Request, res: express.Response): void => {
      if (this.isCrossProviderRunning) {
        res.status(409).json({ error: "Provider cross-reference already running", status: this.crossProviderStatus });
        return;
      }
      this.logger.info("Manual provider cross-reference trigger initiated");
      this.runCrossProviderJob().catch((error) => this.logger.error("Manual cross-provider trigger failed:", error));
      res.json({ message: "Provider anomaly cross-reference triggered manually", timestamp: new Date().toISOString() });
    };
    this.app.post("/cron/cross-provider", triggerCrossProvider);
    this.app.get("/cron/cross-provider", triggerCrossProvider);

    // Provider × data-load-error cross-reference: status + manual trigger. Independent guard
    // (does not touch releases), so it never consults busyWith().
    this.app.get("/cron/provider-load-errors/status", (_req, res) => {
      res.json({ ...this.loadErrorProviderStatus, isRunning: this.isLoadErrorProviderRunning });
    });
    const triggerLoadErrorProvider = (_req: express.Request, res: express.Response): void => {
      if (this.isLoadErrorProviderRunning) {
        res.status(409).json({ error: "Provider load-error cross-reference already running", status: this.loadErrorProviderStatus });
        return;
      }
      this.logger.info("Manual provider load-error cross-reference trigger initiated");
      this.runLoadErrorProviderJob().catch((error) => this.logger.error("Manual provider-load-errors trigger failed:", error));
      res.json({ message: "Provider load-error cross-reference triggered manually", timestamp: new Date().toISOString() });
    };
    this.app.post("/cron/provider-load-errors", triggerLoadErrorProvider);
    this.app.get("/cron/provider-load-errors", triggerLoadErrorProvider);

    // Organism-group rollups: status + manual trigger. Independent guard (does not touch releases).
    this.app.get("/cron/organism-groups/status", (_req, res) => {
      res.json({ ...this.organismGroupStatus, isRunning: this.isOrganismGroupRunning });
    });
    const triggerOrganismGroups = (_req: express.Request, res: express.Response): void => {
      if (this.isOrganismGroupRunning) {
        res.status(409).json({ error: "Organism-group refresh already running", status: this.organismGroupStatus });
        return;
      }
      this.logger.info("Manual organism-group refresh trigger initiated");
      this.runOrganismGroupJob().catch((error) => this.logger.error("Manual organism-group trigger failed:", error));
      res.json({ message: "Organism-group refresh triggered manually", timestamp: new Date().toISOString() });
    };
    this.app.post("/cron/organism-groups", triggerOrganismGroups);
    this.app.get("/cron/organism-groups", triggerOrganismGroups);

    // Product-variant distributions: status + manual trigger. Independent guard (scrapes the
    // gov características; writes its own product_variants), so it never consults busyWith().
    this.app.get("/cron/product-variants/status", (_req, res) => {
      res.json({ ...this.productVariantsStatus, isRunning: this.isProductVariantsRunning });
    });
    const triggerProductVariants = (_req: express.Request, res: express.Response): void => {
      if (this.isProductVariantsRunning) {
        res.status(409).json({ error: "Product-variant refresh already running", status: this.productVariantsStatus });
        return;
      }
      this.logger.info("Manual product-variant refresh trigger initiated");
      this.runProductVariantsJob().catch((error) => this.logger.error("Manual product-variant trigger failed:", error));
      res.json({ message: "Product-variant refresh triggered manually", timestamp: new Date().toISOString() });
    };
    this.app.post("/cron/product-variants", triggerProductVariants);
    this.app.get("/cron/product-variants", triggerProductVariants);

    // Spending topics: status + manual trigger. Independent guard (own collections).
    this.app.get("/cron/topic-spending/status", (_req, res) => {
      res.json({ ...this.topicSpendingStatus, isRunning: this.isTopicSpendingRunning });
    });
    const triggerTopicSpending = (_req: express.Request, res: express.Response): void => {
      if (this.isTopicSpendingRunning) {
        res.status(409).json({ error: "Topic-spending refresh already running", status: this.topicSpendingStatus });
        return;
      }
      this.logger.info("Manual topic-spending refresh trigger initiated");
      this.runTopicSpendingJob().catch((error) => this.logger.error("Manual topic-spending trigger failed:", error));
      res.json({ message: "Topic-spending refresh triggered manually", timestamp: new Date().toISOString() });
    };
    this.app.post("/cron/topic-spending", triggerTopicSpending);
    this.app.get("/cron/topic-spending", triggerTopicSpending);

    // Webhook delivery: status + manual trigger. Independent guard (writes its own
    // webhook_deliveries), so it never consults busyWith().
    this.app.get("/cron/webhooks/status", (_req, res) => {
      res.json({ ...this.webhooksStatus, isRunning: this.isWebhooksRunning });
    });
    const triggerWebhooks = (_req: express.Request, res: express.Response): void => {
      if (this.isWebhooksRunning) {
        res.status(409).json({ error: "Webhook delivery already running", status: this.webhooksStatus });
        return;
      }
      this.logger.info("Manual webhook delivery trigger initiated");
      this.runWebhooksJob().catch((error) => this.logger.error("Manual webhook trigger failed:", error));
      res.json({ message: "Webhook delivery triggered manually", timestamp: new Date().toISOString() });
    };
    this.app.post("/cron/webhooks", triggerWebhooks);
    this.app.get("/cron/webhooks", triggerWebhooks);

    // Tender-forecast recurrence rollup: status + manual trigger. Independent guard (full-collection
    // scan of releases, writes its own tender_forecast collection), so it never consults busyWith().
    this.app.get("/cron/tender-forecast/status", (_req, res) => {
      res.json({ ...this.tenderForecastStatus, isRunning: this.isTenderForecastRunning });
    });
    const triggerTenderForecast = (_req: express.Request, res: express.Response): void => {
      if (this.isTenderForecastRunning) {
        res.status(409).json({ error: "Tender-forecast refresh already running", status: this.tenderForecastStatus });
        return;
      }
      this.logger.info("Manual tender-forecast refresh trigger initiated");
      this.runTenderForecastJob().catch((error) => this.logger.error("Manual tender-forecast trigger failed:", error));
      res.json({ message: "Tender-forecast refresh triggered manually", timestamp: new Date().toISOString() });
    };
    this.app.post("/cron/tender-forecast", triggerTenderForecast);
    this.app.get("/cron/tender-forecast", triggerTenderForecast);

    // Monitor de Llamados: open-calls sync, reminders, digest — status + triggers
    this.app.get("/cron/open-calls/status", (_req, res) => {
      res.json({ ...this.openCallsStatus, isRunning: this.isOpenCallsRunning });
    });
    const triggerOpenCalls = (_req: express.Request, res: express.Response): void => {
      if (this.isOpenCallsRunning) {
        res.status(409).json({ error: "Open-calls sync already running", status: this.openCallsStatus });
        return;
      }
      this.logger.info("Manual open-calls sync trigger initiated");
      this.runOpenCallsJob().catch((error) => this.logger.error("Manual open-calls trigger failed:", error));
      res.json({ message: "Open-calls sync triggered manually", timestamp: new Date().toISOString() });
    };
    this.app.post("/cron/open-calls", triggerOpenCalls);
    this.app.get("/cron/open-calls", triggerOpenCalls);

    const triggerReminders = (_req: express.Request, res: express.Response): void => {
      if (this.isRemindersRunning) {
        res.status(409).json({ error: "Reminders job already running", status: this.remindersStatus });
        return;
      }
      this.logger.info("Manual reminders trigger initiated");
      this.runRemindersJob().catch((error) => this.logger.error("Manual reminders trigger failed:", error));
      res.json({ message: "Deadline reminders triggered manually", timestamp: new Date().toISOString() });
    };
    this.app.post("/cron/reminders", triggerReminders);
    this.app.get("/cron/reminders", triggerReminders);

    const triggerDigest = (_req: express.Request, res: express.Response): void => {
      if (this.isDigestRunning) {
        res.status(409).json({ error: "Digest job already running", status: this.digestStatus });
        return;
      }
      this.logger.info("Manual digest trigger initiated");
      this.runDigestJob().catch((error) => this.logger.error("Manual digest trigger failed:", error));
      res.json({ message: "Alert digest triggered manually", timestamp: new Date().toISOString() });
    };
    this.app.post("/cron/digest", triggerDigest);
    this.app.get("/cron/digest", triggerDigest);

    this.app.get("/cron/newsletter/status", (_req, res) => {
      res.json({ ...this.newsletterStatus, isRunning: this.isNewsletterRunning });
    });
    const triggerNewsletter = (_req: express.Request, res: express.Response): void => {
      if (this.isNewsletterRunning) {
        res.status(409).json({ error: "Weekly newsletter already running", status: this.newsletterStatus });
        return;
      }
      this.logger.info("Manual weekly newsletter trigger initiated");
      this.runNewsletterJob().catch((error) => this.logger.error("Manual weekly newsletter trigger failed:", error));
      res.json({ message: "Weekly newsletter triggered manually", timestamp: new Date().toISOString() });
    };
    this.app.post("/cron/newsletter", triggerNewsletter);
    this.app.get("/cron/newsletter", triggerNewsletter);

    // Nota diaria: estado + disparo manual.
    this.app.get("/cron/daily-investigation/status", (_req, res) => {
      res.json({ ...this.dailyInvestigationStatus, isRunning: this.isDailyInvestigationRunning });
    });
    const triggerDailyInvestigation = (_req: express.Request, res: express.Response): void => {
      if (this.isDailyInvestigationRunning) {
        res.status(409).json({ error: "Daily investigation already running", status: this.dailyInvestigationStatus });
        return;
      }
      this.logger.info("Manual daily investigation trigger initiated");
      this.runDailyInvestigationJob().catch((error) => this.logger.error("Manual daily investigation trigger failed:", error));
      res.json({ message: "Daily investigation triggered manually", timestamp: new Date().toISOString() });
    };
    this.app.post("/cron/daily-investigation", triggerDailyInvestigation);
    this.app.get("/cron/daily-investigation", triggerDailyInvestigation);

    // Edición diaria del newsletter: estado + disparo manual.
    this.app.get("/cron/daily-newsletter/status", (_req, res) => {
      res.json({ ...this.dailyNewsletterStatus, isRunning: this.isDailyNewsletterRunning });
    });
    const triggerDailyNewsletter = (_req: express.Request, res: express.Response): void => {
      if (this.isDailyNewsletterRunning) {
        res.status(409).json({ error: "Daily newsletter already running", status: this.dailyNewsletterStatus });
        return;
      }
      this.logger.info("Manual daily newsletter trigger initiated");
      this.runDailyNewsletterJob().catch((error) => this.logger.error("Manual daily newsletter trigger failed:", error));
      res.json({ message: "Daily newsletter triggered manually", timestamp: new Date().toISOString() });
    };
    this.app.post("/cron/daily-newsletter", triggerDailyNewsletter);
    this.app.get("/cron/daily-newsletter", triggerDailyNewsletter);

    // SICE catalog import: status + manual trigger.
    this.app.get("/cron/import-catalog/status", (_req, res) => {
      res.json({ ...this.catalogStatus, isRunning: this.isCatalogRunning });
    });
    const triggerCatalog = (req: express.Request, res: express.Response): void => {
      if (this.isCatalogRunning) {
        res.status(409).json({ error: "Catalog import already running", status: this.catalogStatus });
        return;
      }
      const force = "force" in req.query;
      this.logger.info(`Manual SICE catalog import trigger initiated${force ? " (force)" : ""}`);
      this.runCatalogImportJob(force).catch((error) => this.logger.error("Manual catalog import trigger failed:", error));
      res.json({ message: "SICE catalog import triggered manually", force, timestamp: new Date().toISOString() });
    };
    this.app.post("/cron/import-catalog", triggerCatalog);
    this.app.get("/cron/import-catalog", triggerCatalog);

    // MongoDB restart endpoint
    this.app.post("/admin/restart-mongodb", async (_req, res) => {
      try {
        this.logger.info("Attempting to restart MongoDB service...");
        await this.restartMongoDBService();
        res.json({
          message: "MongoDB service restart initiated",
          timestamp: new Date().toISOString(),
        });
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        this.logger.error("MongoDB restart failed:", errorMessage);
        res.status(500).json({
          error: errorMessage,
          timestamp: new Date().toISOString(),
        });
      }
    });
  }

  private async performHealthCheck(): Promise<any> {
    const healthData: any = {
      status: "healthy",
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
      environment: process.env.NODE_ENV || "development",
      mongodb: {
        status: "unknown",
        connected: false,
      },
      cronjob: {
        ...this.jobStatus,
        nextRun: this.getNextRunTime(),
        isRunning: this.isJobRunning,
      },
      reconcile: {
        ...this.reconcileStatus,
        isRunning: this.isReconcileRunning,
        monthsBack: this.reconcileMonthsBack,
      },
      analytics: {
        ...this.analyticsStatus,
        isRunning: this.isAnalyticsRunning,
      },
      anomalies: {
        ...this.anomalyStatus,
        isRunning: this.isAnomalyRunning,
      },
      anomalyAi: {
        ...this.anomalyAiStatus,
        isRunning: this.isAnomalyAiRunning,
      },
    };

    // Check MongoDB connection
    try {
      const isConnected = this.databaseService.isConnected();

      if (!isConnected) {
        // Try to connect if not connected
        await this.databaseService.connect(this.mongoUri);
      }

      // Verify connection by performing a simple operation
      const mongoose = require("mongoose");
      await mongoose.connection.db.admin().ping();

      healthData.mongodb = {
        status: "healthy",
        connected: true,
        readyState: mongoose.connection.readyState,
      };
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.logger.error("MongoDB health check failed:", errorMessage);

      healthData.mongodb = {
        status: "unhealthy",
        connected: false,
        error: errorMessage,
      };

      // Attempt to restart MongoDB service if connection fails
      try {
        this.logger.info("MongoDB appears unhealthy, attempting service restart...");
        await this.restartMongoDBService();
        healthData.mongodb.restartAttempted = true;
        healthData.mongodb.restartTime = new Date().toISOString();
      } catch (restartError) {
        const restartErrorMessage = restartError instanceof Error ? restartError.message : String(restartError);
        this.logger.error("MongoDB restart attempt failed:", restartErrorMessage);
        healthData.mongodb.restartError = restartErrorMessage;
      }

      healthData.status = "degraded";
    }

    return healthData;
  }

  private async restartMongoDBService(): Promise<void> {
    try {
      this.logger.info("Executing MongoDB service restart...");

      // First try to stop the service gracefully
      try {
        await execAsync("sudo systemctl stop mongod", { timeout: 30000 });
        this.logger.info("MongoDB service stopped");
      } catch (stopError) {
        this.logger.warn("MongoDB stop command failed, continuing with restart...");
      }

      // Wait a moment for the service to fully stop
      await new Promise((resolve) => setTimeout(resolve, 2000));

      // Start the service
      const { stderr } = await execAsync("sudo systemctl start mongod", { timeout: 30000 });

      if (stderr && !stderr.includes("Warning")) {
        throw new Error(`MongoDB restart stderr: ${stderr}`);
      }

      this.logger.info("MongoDB service restart completed successfully");

      // Wait for MongoDB to be ready and try to reconnect
      await new Promise((resolve) => setTimeout(resolve, 5000));

      // Try to reconnect our database service
      if (this.databaseService.isConnected()) {
        await this.databaseService.disconnect();
      }

      await this.databaseService.connect(this.mongoUri);
      this.logger.info("Database reconnection successful after MongoDB restart");
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.logger.error("MongoDB service restart failed:", errorMessage);
      throw new Error(`Failed to restart MongoDB service: ${errorMessage}`);
    }
  }

  private setupCronJob(): void {
    // Ingest runs hourly at :05 so newly awarded contracts show up within the hour instead of
    // waiting for the next midnight. This is cheap despite the "last 7 days" name: it pulls the
    // current month's RSS feed, diffs the IDs against what is already stored, and only fetches
    // releases that are new or were re-published upstream. A quiet hour costs ~2 RSS requests.
    const cronExpression = "5 * * * *";

    cron.schedule(
      cronExpression,
      async () => {
        await this.runDailyUploadJob();
      },
      {
        timezone: "America/Montevideo", // Uruguay timezone
      }
    );

    this.logger.info(`Ingest job scheduled with expression: ${cronExpression} (Uruguay timezone)`);
    this.jobStatus.nextRun = this.getNextRunTime();

    // Analytics rebuild. Every 6 hours at :30, offset from the :05 ingest so the two do not overlap.
    // Nothing scheduled this before, which is why every pre-calculated collection was still serving
    // figures from the last manual run.
    const analyticsExpression = "30 */6 * * *";
    cron.schedule(
      analyticsExpression,
      async () => {
        await this.runAnalyticsJob();
      },
      { timezone: "America/Montevideo" }
    );
    this.logger.info(`Analytics job scheduled with expression: ${analyticsExpression} (Uruguay timezone)`);

    // Anomaly detection. Daily at 04:15, after the 00:30 analytics pass. Rebuilds the price
    // baselines and rescores recent releases against them.
    const anomalyExpression = "15 4 * * *";
    cron.schedule(
      anomalyExpression,
      async () => {
        await this.runAnomalyJob();
      },
      { timezone: "America/Montevideo" }
    );
    this.logger.info(`Anomaly job scheduled with expression: ${anomalyExpression} (Uruguay timezone)`);

    // Hourly bounded retry/backfill. Source-date ordering means the public page's
    // newest flags get explanations first, regardless of severity. The nightly
    // lane below still drains every high/critical flag without a limit.
    const anomalyAiExpression = "50 * * * *";
    cron.schedule(
      anomalyAiExpression,
      async () => {
        await this.runRecentAnomalyAiBatch(true);
      },
      { timezone: "America/Montevideo" }
    );
    this.logger.info(`AI anomaly retry/backfill scheduled with expression: ${anomalyAiExpression} (Uruguay timezone)`);

    // Weekly reconciliation: every Sunday at 02:00 (Uruguay time) re-check non-final releases
    // from the last N months against the live API to catch late awards / silent edits.
    const reconcileExpression = "0 2 * * 0";
    cron.schedule(
      reconcileExpression,
      async () => {
        await this.runReconcileJob();
      },
      {
        timezone: "America/Montevideo",
      }
    );

    this.logger.info(`Reconciliation job scheduled with expression: ${reconcileExpression} (Uruguay timezone)`);

    // Open-calls sync hourly at :20 — after the :05 release ingest lands the new
    // llamados, project them into open_calls, match against watches, and email
    // instant-frequency users. Independent of busyWith (reads releases, writes
    // its own collections).
    const openCallsExpression = "20 * * * *";
    cron.schedule(
      openCallsExpression,
      async () => {
        await this.runOpenCallsJob();
      },
      { timezone: "America/Montevideo" }
    );
    this.logger.info(`Open-calls sync scheduled with expression: ${openCallsExpression} (Uruguay timezone)`);

    // Deadline reminders daily at 05:00.
    const remindersExpression = "0 5 * * *";
    cron.schedule(
      remindersExpression,
      async () => {
        await this.runRemindersJob();
      },
      { timezone: "America/Montevideo" }
    );
    this.logger.info(`Deadline reminders scheduled with expression: ${remindersExpression} (Uruguay timezone)`);

    // Pedidos automáticos de información (Ley 18.381). A las 9 elige casos, después del detector
    // (04:15) y su triage. Cada hora hasta las 17 envía los que ya cumplieron las 24 horas del aviso.
    // Elige también el fin de semana: avisado el sábado, el pedido sale el lunes a las 9.
    // Apagado salvo INFO_REQUESTS_ENABLED=true.
    for (const [expression, args] of [["0 9 * * *", ["--select", "--send"]], ["0 10-17 * * 1-5", ["--send"]]] as const) {
      cron.schedule(expression, () => this.runInfoRequestsJob([...args]), { timezone: "America/Montevideo" });
      this.logger.info(`Information requests scheduled with expression: ${expression} (Uruguay timezone)`);
    }

    // Daily alert digest at 08:00 (for frequency:'daily' users).
    const digestExpression = "0 8 * * *";
    cron.schedule(
      digestExpression,
      async () => {
        await this.runDigestJob();
      },
      { timezone: "America/Montevideo" }
    );
    this.logger.info(`Alert digest scheduled with expression: ${digestExpression} (Uruguay timezone)`);

    // Monday 09:15 publishes the previous completed Monday–Sunday. It runs after
    // the nightly anomaly detector/AI review and after the :05 ingest, so both the
    // objective alert counts and the award ranking are settled before publication.
    const newsletterExpression = "15 9 * * 1";
    cron.schedule(
      newsletterExpression,
      async () => {
        await this.runNewsletterJob();
      },
      { timezone: "America/Montevideo" }
    );
    this.logger.info(`Weekly newsletter scheduled with expression: ${newsletterExpression} (Uruguay timezone)`);

    // Nota diaria a las 07:10. Va DESPUÉS de todo el pipeline nocturno: el detector de
    // anomalías (04:15) y su triage, los tres scrapers (03:20, 03:50, 04:20), la prensa por
    // organismo (04:50), las señales de gestión (05:30) y los dos cruces por proveedor (06:00
    // y 06:30). Cualquier hora anterior mediría un corpus a medio actualizar.
    const dailyInvestigationExpression = "10 7 * * *";
    cron.schedule(
      dailyInvestigationExpression,
      async () => {
        await this.runDailyInvestigationJob();
      },
      { timezone: "America/Montevideo" }
    );
    this.logger.info(`Daily investigation scheduled with expression: ${dailyInvestigationExpression} (Uruguay timezone)`);

    // Edición diaria a las 08:30, ochenta minutos después de la nota. Las 08:00 ya son del
    // digest de alertas, y dos envíos masivos en el mismo minuto compiten por el mismo
    // transporte de correo.
    const dailyNewsletterExpression = "30 8 * * *";
    cron.schedule(
      dailyNewsletterExpression,
      async () => {
        await this.runDailyNewsletterJob();
      },
      { timezone: "America/Montevideo" }
    );
    this.logger.info(`Daily newsletter scheduled with expression: ${dailyNewsletterExpression} (Uruguay timezone)`);

    // AI pliego summaries (eager), every 4 hours at :40 — offset from the :20
    // open-calls sync so fresh llamados already have their pliegos. Prioritizes
    // still-biddable calls closing soonest and regenerates on pliego modifications.
    // Self-paced under the free per-model RPM ceiling (Gemini → Groq ladder), and
    // per-run capped (PLIEGO_EAGER_LIMIT) to stay well within the 1000 RPD/model.
    const pliegoSummaryExpression = "40 */4 * * *";
    cron.schedule(
      pliegoSummaryExpression,
      async () => {
        if (this.isPliegoSummaryRunning || this.isAnomalyAiRunning) {
          this.logger.warn(`Pliego AI summary skipped - ${this.isPliegoSummaryRunning ? "already running" : "anomaly AI triage is using the shared model quota"}`);
          return;
        }
        this.isPliegoSummaryRunning = true;
        try {
          this.logger.info("Starting pliego AI summary (eager)...");
          await this.runJobProcess("jobs/pliego-summary", ["--eager"]);
          this.logger.info("Pliego AI summary completed successfully");
        } catch (error) {
          this.logger.error("Pliego AI summary failed:", error instanceof Error ? error : String(error));
        } finally {
          this.isPliegoSummaryRunning = false;
        }
      },
      { timezone: "America/Montevideo" }
    );
    this.logger.info(`Pliego AI summary scheduled with expression: ${pliegoSummaryExpression} (Uruguay timezone)`);

    // SICE catalog import, weekly Monday 03:00. The ACCE catalog dump regenerates
    // ~daily but changes slowly; weekly is ample and the job self-skips when the
    // TGZ ETag/Last-Modified is unchanged. Independent of busyWith (own collections).
    const catalogExpression = "0 3 * * 1";
    cron.schedule(
      catalogExpression,
      async () => {
        await this.runCatalogImportJob();
      },
      { timezone: "America/Montevideo" }
    );
    this.logger.info(`SICE catalog import scheduled with expression: ${catalogExpression} (Uruguay timezone)`);

    // Provider × unexplained-anomaly cross-reference, daily at 06:00 — after the 04:15 detector +
    // AI triage have written fresh aiVerdicts, so it groups the current unexplained set. Light job
    // (reads a few hundred flags), independent of busyWith (writes its own collections).
    const crossProviderExpression = "0 6 * * *";
    cron.schedule(
      crossProviderExpression,
      async () => {
        await this.runCrossProviderJob();
      },
      { timezone: "America/Montevideo" }
    );
    this.logger.info(`Provider anomaly cross-reference scheduled with expression: ${crossProviderExpression} (Uruguay timezone)`);

    // Provider × data-load-error cross-reference, daily at 06:30 — right after the 06:00 unexplained
    // cross-reference, on the same fresh aiVerdicts. Light job (~1k flags), independent of busyWith
    // (writes its own collections). Feeds /analytics/proveedores-errores-carga.
    const loadErrorProviderExpression = "30 6 * * *";
    cron.schedule(
      loadErrorProviderExpression,
      async () => {
        await this.runLoadErrorProviderJob();
      },
      { timezone: "America/Montevideo" }
    );
    this.logger.info(`Provider load-error cross-reference scheduled with expression: ${loadErrorProviderExpression} (Uruguay timezone)`);

    // Organism-group spending rollups, Sundays at 03:00 (~85s full-collection aggregation, writes its
    // own collection). Este y los dos que siguen corren el domingo DESPUÉS de la reconciliación de las
    // 02:00, que corrige montos y dura 48 minutos (20-12-2026). Eran mensuales: el 24-12-2026 la serie de evolución publicaba
    // $ 18.905 M para 2004 y la base ya corregida daba $ 7.019 M.
    const organismGroupExpression = "0 3 * * 0";
    cron.schedule(
      organismGroupExpression,
      async () => {
        await this.runOrganismGroupJob();
      },
      { timezone: "America/Montevideo" }
    );
    this.logger.info(`Organism-group refresh scheduled with expression: ${organismGroupExpression} (Uruguay timezone)`);

    // Departmental procurement indicators for the party comparison page, Sundays at 03:30,
    // after the organism-group rollup. Same full-collection scan cost (~170s); writes its own
    // dept_indicators collection, independent of busyWith.
    const deptIndicatorsExpression = "30 3 * * 0";
    cron.schedule(
      deptIndicatorsExpression,
      async () => {
        try {
          this.logger.info("Starting dept-indicators refresh...");
          await this.runJobProcess("jobs/refresh-dept-indicators");
          this.logger.info("Dept-indicators refresh completed successfully");
        } catch (error) {
          this.logger.error("Dept-indicators refresh failed:", error instanceof Error ? error : String(error));
        }
      },
      { timezone: "America/Montevideo" }
    );
    this.logger.info(`Dept-indicators refresh scheduled with expression: ${deptIndicatorsExpression} (Uruguay timezone)`);

    // Señales de gestión — per-organism procurement indicators, daily at 05:30. It reads the
    // anomalies collection for its unexplained-flags signal, so it runs AFTER the 04:15 detector and
    // its AI triage lane rather than alongside them. ~110s of COLLSCANs over `releases`; writes only
    // its own integrity_signals collection, so it is independent of busyWith.
    const integritySignalsExpression = "30 5 * * *";
    cron.schedule(
      integritySignalsExpression,
      async () => {
        try {
          this.logger.info("Starting integrity-signals refresh...");
          await this.runJobProcess("jobs/refresh-integrity-signals");
          this.logger.info("Integrity-signals refresh completed successfully");
        } catch (error) {
          this.logger.error("Integrity-signals refresh failed:", error instanceof Error ? error : String(error));
        }
      },
      { timezone: "America/Montevideo" }
    );
    this.logger.info(`Integrity-signals refresh scheduled with expression: ${integritySignalsExpression} (Uruguay timezone)`);

    // JUTEP omisos roster, weekly on Monday at 06:15. JUTEP republishes a handful of times a year,
    // so this is a cheap 5s upsert of ~2.4k rows that keeps the roster current without polling.
    const jutepExpression = "15 6 * * 1";
    cron.schedule(
      jutepExpression,
      async () => {
        try {
          this.logger.info("Starting JUTEP omisos load...");
          await this.runJobProcess("jobs/load-jutep-omisos");
          this.logger.info("JUTEP omisos load completed successfully");
        } catch (error) {
          this.logger.error("JUTEP omisos load failed:", error instanceof Error ? error : String(error));
        }
      },
      { timezone: "America/Montevideo" }
    );
    this.logger.info(`JUTEP omisos load scheduled with expression: ${jutepExpression} (Uruguay timezone)`);

    // UDECO consumer-protection sanctions, weekly on Monday at 06:40 — right after the JUTEP load,
    // and both are small: UDECO republishes a few times a year and the file is ~1.5k rows. The
    // cross-reference runs straight after, because it reads what the loader just wrote.
    const udecoExpression = "40 6 * * 1";
    cron.schedule(
      udecoExpression,
      async () => {
        try {
          this.logger.info("Starting UDECO sanctions load...");
          await this.runJobProcess("jobs/load-udeco-sanctions");
          await this.runJobProcess("jobs/refresh-udeco-crossref");
          this.logger.info("UDECO sanctions load + cross-reference completed successfully");
        } catch (error) {
          this.logger.error("UDECO sanctions load failed:", error instanceof Error ? error : String(error));
        }
      },
      { timezone: "America/Montevideo" }
    );
    this.logger.info(`UDECO sanctions load scheduled with expression: ${udecoExpression} (Uruguay timezone)`);

    // Judicial spending (OPP budget credit), monthly on the 1st at 06:00. OPP republishes the
    // yearly files once a year at most, and the whole load is eleven SQL queries against the CKAN
    // datastore — a monthly tick is already generous. It runs last of the monthly block so a slow
    // third-party WAF never delays the rollups the site reads.
    const judicialExpression = "0 6 1 * *";
    cron.schedule(
      judicialExpression,
      async () => {
        try {
          this.logger.info("Starting judicial spending load...");
          await this.runJobProcess("jobs/load-judicial-spending");
          this.logger.info("Judicial spending load completed successfully");
        } catch (error) {
          this.logger.error("Judicial spending load failed:", error instanceof Error ? error : String(error));
        }
      },
      { timezone: "America/Montevideo" }
    );
    this.logger.info(`Judicial spending load scheduled with expression: ${judicialExpression} (Uruguay timezone)`);

    // Acta bidder extraction, nightly at 03:20 with a BOUNDED batch. Deliberately small and slow:
    // it pulls PDFs from comprasestatales one at a time with a delay, and every probed call is
    // recorded (including the silent ones) so a re-run never re-reads. A backlog drains over
    // nights rather than in one grind that throttles the source — a previous session already did
    // that to this host with the reiteración probe.
    const actaBiddersExpression = "20 3 * * *";
    cron.schedule(
      actaBiddersExpression,
      async () => {
        try {
          this.logger.info("Starting acta bidder extraction...");
          await this.runJobProcess("jobs/extract-acta-bidders", ["--limit=400"]);
          this.logger.info("Acta bidder extraction completed successfully");
        } catch (error) {
          this.logger.error("Acta bidder extraction failed:", error instanceof Error ? error : String(error));
        }
      },
      { timezone: "America/Montevideo" }
    );
    this.logger.info(`Acta bidder extraction scheduled with expression: ${actaBiddersExpression} (Uruguay timezone)`);

    // HTML bidder scrape, nightly at 03:50 — half an hour AFTER the acta pass so the two never
    // hit comprasestatales at once. Same bounded, resumable shape and the same reason. This one
    // matters more: the acta enumerates offers in ~8% of cases, the HTML block in ~100%, so this
    // is what the single-bidder indicator is built on. 600/night; the backlog is large and
    // draining it politely is the whole design.
    const callBiddersExpression = "50 3 * * *";
    cron.schedule(
      callBiddersExpression,
      async () => {
        try {
          this.logger.info("Starting HTML bidder scrape...");
          await this.runJobProcess("jobs/scrape-call-bidders", ["--limit=600"]);
          // The indicator reads what the scrape just wrote; running it here keeps the page
          // at most one night behind the data instead of a whole day.
          await this.runJobProcess("jobs/refresh-bidder-competition");
          this.logger.info("HTML bidder scrape + competition rollup completed successfully");
        } catch (error) {
          this.logger.error("HTML bidder scrape failed:", error instanceof Error ? error : String(error));
        }
      },
      { timezone: "America/Montevideo" }
    );
    this.logger.info(`HTML bidder scrape scheduled with expression: ${callBiddersExpression} (Uruguay timezone)`);

    // Adjudicaciones que el feed mensual no publica, todas las noches a las 21:30. Termina antes de
    // la analítica de las 00:30 y no coincide con los barridos de oferentes de las 03:20 y 03:50.
    // Antes, las compras cuya moneda el feed no distingue. Después, las
    // reiteraciones de las compras integradas, que se buscaban con otro nombre de archivo.
    const portalAwardsExpression = "30 21 * * *";
    cron.schedule(
      portalAwardsExpression,
      async () => {
        if (this.isPortalSyncRunning) {
          this.logger.warn("Portal awards sync skipped - already running");
          return;
        }
        this.isPortalSyncRunning = true;
        for (const [job, args] of [
          ["jobs/verify-currencies", ["--commit", "--limit=1500"]],
          ["jobs/sync-portal-releases", ["--awards", "--limit=2500"]],
          ["jobs/backfill-reiteracion-docs", ["--integrated", "--limit", "5000", "--concurrency", "2"]],
        ] as const) {
          try {
            this.logger.info(`Starting ${job}...`);
            await this.runJobProcess(job, [...args]);
            this.logger.info(`${job} completed successfully`);
          } catch (error) {
            this.logger.error(`${job} failed:`, error instanceof Error ? error : String(error));
          }
        }
        this.isPortalSyncRunning = false;
      },
      { timezone: "America/Montevideo" }
    );
    this.logger.info(`Portal awards sync scheduled with expression: ${portalAwardsExpression} (Uruguay timezone)`);

    // Court of Accounts archive, nightly at 04:20 — after both bidder passes, so the three
    // scrapers never overlap and only one government host is being read at a time. The
    // archive walks sequential ids newest-first and every probed id is stored (including the
    // ones that do not exist), so a re-run never re-fetches. 400/night: the backlog is tens
    // of thousands of records and grinding it in one go is exactly what throttled this same
    // host before.
    const tcrExpression = "20 4 * * *";
    cron.schedule(
      tcrExpression,
      async () => {
        try {
          this.logger.info("Starting Court of Accounts resolution scrape...");
          await this.runJobProcess("jobs/scrape-tcr-resolutions", ["--limit=400"]);
          this.logger.info("Court of Accounts resolution scrape completed successfully");
        } catch (error) {
          this.logger.error("Court of Accounts resolution scrape failed:", error instanceof Error ? error : String(error));
        }
        // Las resoluciones de reiteración nuevas, un pedido por segundo. Las leen el armador de las 05:10 y la nota diaria.
        try {
          await this.runJobProcess("jobs/fetch-reiteracion-docs", ["--limit=400"]);
        } catch (error) {
          this.logger.error("jobs/fetch-reiteracion-docs failed:", error instanceof Error ? error : String(error));
        }
      },
      { timezone: "America/Montevideo" }
    );
    this.logger.info(`Court of Accounts scrape scheduled with expression: ${tcrExpression} (Uruguay timezone)`);

    // Fichas de caso armadas desde el gasto reiterado y el Tribunal de Cuentas, cada día a las 05:10.
    // Citan montos que el corrector de totales puede cambiar en cualquier corrida. Cada armador tarda 2 s.
    const derivedCasosExpression = "10 5 * * *";
    cron.schedule(
      derivedCasosExpression,
      async () => {
        for (const job of ["jobs/build-derived-casos", "jobs/build-tcr-casos"]) {
          try {
            await this.runJobProcess(job);
          } catch (error) {
            this.logger.error(`${job} failed:`, error instanceof Error ? error : String(error));
          }
        }
      },
      { timezone: "America/Montevideo" }
    );
    this.logger.info(`Derived case files scheduled with expression: ${derivedCasosExpression} (Uruguay timezone)`);

    // Cifras de los canales del directorio de YouTube, cada día a las 05:50.
    //
    // Sólo remide lo que envejece —suscriptores, videos, vistas, último video y de
    // qué habla cada canal—; quién entra al directorio y con qué prueba de identidad
    // es una decisión editorial que vive en app/data/canales-youtube.ts. Cuando un
    // canal deja de publicar «Uruguay», el job lo avisa en el log y no lo saca.
    //
    // Con YOUTUBE_API_KEY cuesta una unidad de cuota; sin ella lee la ficha pública.
    const youtubeChannelsExpression = "50 5 * * *";
    cron.schedule(
      youtubeChannelsExpression,
      async () => {
        try {
          this.logger.info("Starting YouTube channel stats refresh...");
          await this.runJobProcess("jobs/refresh-youtube-channels");
          this.logger.info("YouTube channel stats refresh completed successfully");
        } catch (error) {
          this.logger.error("YouTube channel stats refresh failed:", error instanceof Error ? error : String(error));
        }
      },
      { timezone: "America/Montevideo" }
    );
    this.logger.info(`YouTube channel stats scheduled with expression: ${youtubeChannelsExpression} (Uruguay timezone)`);

    // Los convenios marco, cada día a las 07:40: su vigencia y el correo a quien los sigue.
    const agreementsExpression = "40 7 * * *";
    cron.schedule(
      agreementsExpression,
      async () => {
        try {
          this.logger.info("Starting framework-agreements refresh...");
          await this.runJobProcess("jobs/refresh-framework-agreements");
          this.logger.info("Framework-agreements refresh completed successfully");
        } catch (error) {
          this.logger.error("Framework-agreements refresh failed:", error instanceof Error ? error : String(error));
        }
      },
      { timezone: "America/Montevideo" }
    );
    this.logger.info(`Framework-agreements refresh scheduled with expression: ${agreementsExpression} (Uruguay timezone)`);

    // Los servicios de /comparativa, cada día a las 06:25: si responden, si su precio sigue publicado
    // y qué servicios nuevos aparecen en Google. La ficha la escribe una persona.
    const tenderServicesExpression = "25 6 * * *";
    cron.schedule(
      tenderServicesExpression,
      async () => {
        try {
          this.logger.info("Starting tender-services check...");
          await this.runJobProcess("jobs/check-tender-services");
          this.logger.info("Tender-services check completed successfully");
        } catch (error) {
          this.logger.error("Tender-services check failed:", error instanceof Error ? error : String(error));
        }
      },
      { timezone: "America/Montevideo" }
    );
    this.logger.info(`Tender-services check scheduled with expression: ${tenderServicesExpression} (Uruguay timezone)`);

    // Las páginas nuevas del día, avisadas a Bing a las 09:40: la nota diaria ya se publicó.
    const indexNowExpression = "40 9 * * *";
    cron.schedule(
      indexNowExpression,
      async () => {
        try {
          this.logger.info("Starting IndexNow submission...");
          await this.runJobProcess("jobs/submit-indexnow", ["--send"]);
          this.logger.info("IndexNow submission completed successfully");
        } catch (error) {
          this.logger.error("IndexNow submission failed:", error instanceof Error ? error : String(error));
        }
      },
      { timezone: "America/Montevideo" }
    );
    this.logger.info(`IndexNow submission scheduled with expression: ${indexNowExpression} (Uruguay timezone)`);

    // Sesiones del Parlamento resumidas en lenguaje llano, dos veces por día.
    //
    // DOS CORRIDAS Y TRES SESIONES POR CORRIDA, no una y dos. Las cámaras subían
    // hasta cinco sesiones en dos días y la cola tomaba dos por día: medido el
    // 19/08/2026, once sesiones esperaban resumen y las más viejas eran de julio.
    // A las 06:40 ya está el video de la sesión de ayer; a las 18:40 entra lo que
    // se subió durante el día.
    //
    // Una sesión de seis horas son ~25 llamadas al modelo para el resumen y ~6
    // para las votaciones. Tres por corrida son ~93, sobre una cuota de 600.
    //
    // Depende de `yt-dlp` en el PATH del servidor: firma el pedido de subtítulos
    // que YouTube dejó de servir abierto, y además descubre las sesiones nuevas
    // cuando el feed Atom del canal contesta 404, que es lo que hace casi siempre.
    const parlamentoExpression = "40 6,18 * * *";
    cron.schedule(
      parlamentoExpression,
      async () => {
        try {
          this.logger.info("Starting parlamento session summaries...");
          await this.runJobProcess("jobs/parlamento/refresh-sessions", ["--limit=3"]);
          this.logger.info("Parlamento session summaries completed successfully");
        } catch (error) {
          this.logger.error("Parlamento session summaries failed:", error instanceof Error ? error : String(error));
        }
      },
      { timezone: "America/Montevideo" }
    );
    this.logger.info(`Parlamento summaries scheduled with expression: ${parlamentoExpression} (Uruguay timezone)`);

    // Press coverage of each organism procurement, nightly at 04:50 — last of the
    // scraper chain and the only one that reads a third party rather than a government
    // host. One query per organism with a delay, and only for entries older than a week:
    // the press does not change hourly and there is no reason to re-ask nightly.
    const organismNewsExpression = "50 4 * * *";
    cron.schedule(
      organismNewsExpression,
      async () => {
        try {
          this.logger.info("Starting organism news refresh...");
          await this.runJobProcess("jobs/refresh-organism-news", ["--limit=80"]);
          this.logger.info("Organism news refresh completed successfully");
        } catch (error) {
          this.logger.error("Organism news refresh failed:", error instanceof Error ? error : String(error));
        }
      },
      { timezone: "America/Montevideo" }
    );
    this.logger.info(`Organism news refresh scheduled with expression: ${organismNewsExpression} (Uruguay timezone)`);

    // Los titulares de la prensa y de Presidencia, cada media hora: un pedido por medio.
    const pressExpression = "7,37 * * * *";
    cron.schedule(
      pressExpression,
      async () => {
        try {
          await this.runJobProcess("jobs/press/refresh-press");
        } catch (error) {
          this.logger.error("Press archive refresh failed:", error instanceof Error ? error : String(error));
        }
        // Un medio caído no frena los seguimientos: los demás trajeron notas.
        try {
          await this.runJobProcess("jobs/press/update-trackings");
        } catch (error) {
          this.logger.error("Trackings update failed:", error instanceof Error ? error : String(error));
        }
      },
      { timezone: "America/Montevideo" }
    );
    this.logger.info(`Press archive scheduled with expression: ${pressExpression} (Uruguay timezone)`);

    // Los temas nuevos, dos veces por día. A otro minuto que el archivo: los dos escriben `trackings`.
    const openTrackingsExpression = "22 9,18 * * *";
    cron.schedule(
      openTrackingsExpression,
      async () => {
        try {
          await this.runJobProcess("jobs/press/open-trackings");
        } catch (error) {
          this.logger.error("Opening trackings failed:", error instanceof Error ? error : String(error));
        }
      },
      { timezone: "America/Montevideo" }
    );
    this.logger.info(`Tracking openings scheduled with expression: ${openTrackingsExpression} (Uruguay timezone)`);

    // El contacto que es de otra empresa sale de la ficha. Los buscadores de contactos agregan datos
    // todo el día, y cuántas empresas comparten un sitio sólo se sabe mirando la colección entera.
    const foreignContactsExpression = "35 5 * * *";
    cron.schedule(
      foreignContactsExpression,
      async () => {
        try {
          this.logger.info("Starting foreign-contacts cleanup...");
          await this.runJobProcess("jobs/clean-foreign-contacts");
          this.logger.info("Foreign-contacts cleanup completed successfully");
        } catch (error) {
          this.logger.error("Foreign-contacts cleanup failed:", error instanceof Error ? error : String(error));
        }
      },
      { timezone: "America/Montevideo" }
    );
    this.logger.info(`Foreign-contacts cleanup scheduled with expression: ${foreignContactsExpression} (Uruguay timezone)`);

    // Year-over-year spending decomposition, every day at 04:00 (~170s) — on Sundays after the two
    // rollups above so the three heavy full-collection scans never overlap. Rebuilds
    // spending_trend, which /gastos and /analytics/evolucion-gasto read. Daily because the
    // corrections run every night: on 25-12-2026 /gastos/2026 still led with a purchase of
    // $ 12.270 M that its own page already showed at $ 32,9 M. `--ai` is deliberately NOT
    // passed here: the deterministic sentences are the safe default for an unattended run.
    const spendingTrendExpression = "0 4 * * *";
    cron.schedule(
      spendingTrendExpression,
      async () => {
        try {
          this.logger.info("Starting spending-trend refresh...");
          await this.runJobProcess("jobs/refresh-spending-trend");
          this.logger.info("Spending-trend refresh completed successfully");
        } catch (error) {
          this.logger.error("Spending-trend refresh failed:", error instanceof Error ? error : String(error));
        }
      },
      { timezone: "America/Montevideo" }
    );
    this.logger.info(`Spending-trend refresh scheduled with expression: ${spendingTrendExpression} (Uruguay timezone)`);

    // Purchasing-contacts directory, weekly on Sunday at 04:30 — a full-collection scan over
    // tender releases' parties[].contactPoint (no index), the same cost class as the rollups
    // above; the contact data changes slowly. Writes its own procurement_contacts collection,
    // independent of busyWith. No other job runs at 04:30 Sunday.
    const contactsExpression = "30 4 * * 0";
    cron.schedule(
      contactsExpression,
      async () => {
        try {
          this.logger.info("Starting purchasing-contacts refresh...");
          await this.runJobProcess("jobs/refresh-contacts");
          this.logger.info("Purchasing-contacts refresh completed successfully");
        } catch (error) {
          this.logger.error("Purchasing-contacts refresh failed:", error instanceof Error ? error : String(error));
        }
      },
      { timezone: "America/Montevideo" }
    );
    this.logger.info(`Purchasing-contacts refresh scheduled with expression: ${contactsExpression} (Uruguay timezone)`);

    // Product-variant distributions, weekly on Sunday at 07:00 — after the daily detector +
    // AI triage, so it scopes the current unexplained set. Heavier than the others (it scrapes
    // gov característica pages for uncached compras), hence weekly; independent of busyWith
    // (writes its own product_variants).
    const productVariantsExpression = "0 7 * * 0";
    cron.schedule(
      productVariantsExpression,
      async () => {
        await this.runProductVariantsJob();
      },
      { timezone: "America/Montevideo" }
    );
    this.logger.info(`Product-variant refresh scheduled with expression: ${productVariantsExpression} (Uruguay timezone)`);

    // Spending topics, weekly on Monday at 06:30 — after the :05 ingest and well before
    // the 09:15 newsletter, so the digest's "novedades" block reads a fresh rollup.
    // Cheap: a few hundred candidates, and a contract whose rules hash is unchanged is
    // never re-sent to the model.
    const topicSpendingExpression = "30 6 * * 1";
    cron.schedule(
      topicSpendingExpression,
      async () => {
        await this.runTopicSpendingJob();
      },
      { timezone: "America/Montevideo" }
    );
    this.logger.info(`Topic-spending refresh scheduled with expression: ${topicSpendingExpression} (Uruguay timezone)`);

    // Webhook delivery every 2 minutes: enqueue deliveries for events seen since the
    // last run and drain the outbox. Cheap and idempotent (dedupeKey), independent of
    // busyWith. A short cadence keeps push latency low for integrations.
    const webhooksExpression = "*/2 * * * *";
    cron.schedule(
      webhooksExpression,
      async () => {
        await this.runWebhooksJob();
      },
      { timezone: "America/Montevideo" }
    );
    this.logger.info(`Webhook delivery scheduled with expression: ${webhooksExpression} (Uruguay timezone)`);

    // Aportes sin confirmar, cada 15 minutos. PayPal anula a las 3 horas una orden aprobada sin cobrar.
    // Sin credenciales de pago, el job termina sin abrir la base.
    const settleDonationsExpression = "*/15 * * * *";
    cron.schedule(settleDonationsExpression, () => this.runSettleDonationsJob(), { timezone: "America/Montevideo" });
    this.logger.info(`Donation settling scheduled with expression: ${settleDonationsExpression} (Uruguay timezone)`);

    // Tender-forecast recurrence rollup, monthly on the 1st at 05:00. No other job is
    // scheduled at 05:00 on the 1st, so this never stacks with another full-collection scan.
    // Full-collection scan of releases; writes its own tender_forecast collection, independent
    // of busyWith. Derived, descriptive (no pre-publication signal in the feed).
    const tenderForecastExpression = "0 5 1 * *";
    cron.schedule(
      tenderForecastExpression,
      async () => {
        await this.runTenderForecastJob();
      },
      { timezone: "America/Montevideo" }
    );
    this.logger.info(`Tender-forecast refresh scheduled with expression: ${tenderForecastExpression} (Uruguay timezone)`);

    // RUPE registry refresh, monthly on the 1st at 06:00 — after tender-forecast (05:00), no
    // stacking. Downloads ARCE's monthly RUPE open-data CSVs into rupe_registry (a
    // geocode-preserving upsert — it never clobbers existing coordinates), then geocodes only
    // the new/changed addresses via the Maps proxy. The first full backfill (~104k addresses)
    // is a manual run on this box; the monthly delta is small, so --limit=5000 covers it.
    // Writes its own rupe_registry; independent of busyWith.
    const rupeExpression = "0 6 1 * *";
    cron.schedule(
      rupeExpression,
      async () => {
        try {
          this.logger.info("Starting RUPE registry refresh (load)...");
          await this.runJobProcess("jobs/load-rupe");
          this.logger.info("RUPE load complete; geocoding new/changed addresses...");
          await this.runJobProcess("jobs/geocode-rupe", ["--limit=5000"]);
          this.logger.info("RUPE registry refresh completed successfully");
          this.logger.info("Seeding registered-never-awarded companies into supplier_contacts...");
          await this.runJobProcess("jobs/seed-rupe-only-contacts");
          this.logger.info("RUPE-only contact seeding completed successfully");
          this.logger.info("Syncing supplier coordinates into the geospatial map index...");
          await this.runJobProcess("jobs/sync-contact-locations");
          this.logger.info("Supplier map locations synchronized successfully");
        } catch (error) {
          this.logger.error("RUPE registry refresh failed:", error instanceof Error ? error : String(error));
        }
      },
      { timezone: "America/Montevideo" }
    );
    this.logger.info(`RUPE registry refresh scheduled with expression: ${rupeExpression} (Uruguay timezone)`);
  }

  /**
   * Next ingest tick: the coming :05. Minute-of-hour is timezone-independent for every zone at a
   * whole-hour offset, so unlike the old next-midnight version this needs no offset arithmetic.
   */
  private getNextRunTime(): Date {
    const next = new Date();
    next.setSeconds(0, 0);
    if (next.getMinutes() >= 5) {
      next.setHours(next.getHours() + 1);
    }
    next.setMinutes(5);
    return next;
  }

  private async runDailyUploadJob(): Promise<void> {
    const busy = this.busyWith();
    if (busy) {
      this.logger.warn(`Skipping ingest - ${busy} is running`);
      return;
    }

    this.isJobRunning = true;
    this.jobStatus.status = "running";
    this.jobStatus.lastRun = new Date();
    this.jobStatus.lastError = null;

    try {
      this.logger.info("=".repeat(50));
      this.logger.info("Starting release upload job (last 7 days)");
      this.logger.info("=".repeat(50));

      const uploader = new ReleaseUploaderNew(this.databaseService, this.logger, this.mongoUri);

      // Run the upload process for last 7 days only
      await uploader.uploadLastSevenDaysFromWeb();

      // Fold in award corrections (ajuste_adjudicacion / awardUpdate) published for the
      // contracts we just ingested. The government never rewrites the original award
      // release when it corrects a data-entry error (e.g. qty 10000 -> 1); it publishes a
      // separate awardUpdate release. Since no money consumer sums an awardUpdate, that
      // correction is otherwise invisible and the inflated original is what gets summed.
      // Incremental (last 10 days of amendments) so this stays a few-hundred-doc pass.
      try {
        const out = await this.runJobProcess("jobs/reconcile-award-amendments", ["--since-days=10"]);
        await this.refreshRollupsAfterReconcile(out);
      } catch (error) {
        this.logger.warn(`Amendment reconcile (incremental) failed: ${error instanceof Error ? error.message : String(error)}`);
      }

      this.jobStatus.status = "idle";
      this.jobStatus.successfulRuns++;
      this.logger.info("Ingest job completed successfully");
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.jobStatus.status = "error";
      this.jobStatus.lastError = errorMessage;
      this.jobStatus.failedRuns++;
      this.logger.error("Ingest job failed:", errorMessage);
    } finally {
      this.isJobRunning = false;
      this.jobStatus.nextRun = this.getNextRunTime();
    }
  }

  private async runReconcileJob(): Promise<void> {
    const busy = this.busyWith();
    if (busy) {
      this.logger.warn(`Skipping reconciliation - ${busy} is running`);
      return;
    }

    this.isReconcileRunning = true;
    this.reconcileStatus.status = "running";
    this.reconcileStatus.lastRun = new Date();
    this.reconcileStatus.lastError = null;

    try {
      this.logger.info("=".repeat(50));
      this.logger.info(`Starting reconciliation job (non-final releases, last ${this.reconcileMonthsBack} months)`);
      this.logger.info("=".repeat(50));

      const uploader = new ReleaseUploaderNew(this.databaseService, this.logger, this.mongoUri);
      const result = await uploader.reconcileNonFinalReleases(this.reconcileMonthsBack);

      // The reconcile above can re-fetch a base award back to its raw upstream (pre-
      // correction) state, so re-apply every amendment correction afterwards. The job is
      // idempotent — records already correct are skipped — so a full pass is cheap here.
      try {
        const out = await this.runJobProcess("jobs/reconcile-award-amendments", []);
        await this.refreshRollupsAfterReconcile(out);
      } catch (error) {
        this.logger.warn(`Amendment reconcile (full) failed: ${error instanceof Error ? error.message : String(error)}`);
      }

      this.reconcileStatus.status = "idle";
      this.reconcileStatus.successfulRuns++;
      this.logger.info(`Reconciliation job completed: scanned ${result.scanned}, updated ${result.updated}, failed ${result.failed}`);
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.reconcileStatus.status = "error";
      this.reconcileStatus.lastError = errorMessage;
      this.reconcileStatus.failedRuns++;
      this.logger.error("Reconciliation job failed:", errorMessage);
    } finally {
      this.isReconcileRunning = false;
    }
  }

  /**
   * Rebuilds supplier/buyer patterns and every pre-calculated dashboard collection.
   * Skipped rather than queued if ingest or a previous pass is still going — a stale dashboard for
   * six more hours beats two rebuilds writing the same collections at once.
   */
  private async runAnalyticsJob(): Promise<void> {
    const busy = this.busyWith();
    if (busy) {
      this.logger.warn(`Skipping analytics refresh - ${busy} is running`);
      return;
    }

    this.isAnalyticsRunning = true;
    this.analyticsStatus.status = "running";
    this.analyticsStatus.lastRun = new Date();
    this.analyticsStatus.lastError = null;
    await markStarted(ANALYTICS_RUN).catch((error) => this.logger.warn("Could not record the analytics start:", error));

    try {
      // BCU monthly rates (USD/EUR/UI) power the "en pesos de hoy" real-value
      // figures. Cheap and first, non-fatal: a rate-API hiccup must never abort
      // the analytics rebuild. Never deletes months, so it just refreshes the
      // recent window and appends the new month each day.
      this.logger.info("Refreshing BCU exchange rates...");
      await this.runJobProcess("jobs/refresh-exchange-rates").catch((error) => {
        this.logger.error("Exchange rate refresh failed (non-fatal):", error);
      });

      // Una sola vez: completa la moneda que el feed no publicó. Va antes del control de totales, que
      // frena los que en dólares resultan imposibles. Terminada, sale sin leer nada.
      await this.runJobProcess("jobs/repair-missing-currency", ["--commit"]).catch((error) => {
        this.logger.error("Missing currency repair failed (non-fatal):", error);
      });

      // Compara los totales grandes con la ficha oficial antes de sumarlos. Es incremental: una
      // corrida normal lee sólo las compras nuevas. No es fatal: el sitio oficial puede estar caído.
      this.logger.info("Checking large totals against the official page...");
      await this.runJobProcess("jobs/correct-lumpsum-artifacts", ["--commit", "--limit=200"]).catch((error) => {
        this.logger.error("Official total check failed (non-fatal):", error);
      });

      this.logger.info("Starting analytics refresh...");
      await this.runJobProcess("jobs/refresh-analytics");

      // filter_data drives the frontend's filter dropdowns (years, buyers, suppliers, statuses,
      // methods). It is a separate script and nothing ever scheduled it either, so the year filter
      // was still offering 2002-2025 with no 2026 — 80,500 releases unreachable from the UI.
      // Runs after the rebuild so a failure here cannot abort the analytics that already landed.
      this.logger.info("Refreshing filter data...");
      await this.runJobProcess("populate-filters");

      // Per catalogue-code analytics (product_analytics), for the /products pages. Non-fatal and
      // last, like populate-filters: a slow product rebuild must not roll back analytics that
      // already landed. Sets a long socket timeout because its four grouped scans over ~2.2M
      // releases legitimately run for minutes (see shared/connection/database.ts).
      this.logger.info("Refreshing product analytics...");
      await this.runJobProcess("jobs/refresh-product-analytics").catch((error) => {
        this.logger.error("Product analytics refresh failed (non-fatal):", error);
      });

      this.analyticsStatus.status = "idle";
      this.analyticsStatus.successfulRuns++;
      this.logger.info("Analytics refresh completed successfully");
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.analyticsStatus.status = "error";
      this.analyticsStatus.lastError = errorMessage;
      this.analyticsStatus.failedRuns++;
      this.logger.error("Analytics refresh failed:", errorMessage);
    } finally {
      await markFinished(ANALYTICS_RUN).catch((error) => this.logger.warn("Could not record the analytics end:", error));
      this.isAnalyticsRunning = false;
    }
  }

  /** Vuelve a correr la analítica que un reinicio cortó. Sus pasos son incrementales o se reemplazan enteros. */
  private async resumeAnalytics(): Promise<void> {
    if (!(await wasInterrupted(ANALYTICS_RUN))) return;
    this.logger.info("The last analytics refresh was interrupted: resuming it");
    for (let attempt = 0; attempt < RESUME_ATTEMPTS && this.busyWith(); attempt++) {
      await new Promise((resolve) => setTimeout(resolve, RESUME_DELAY_MS));
    }
    await this.runAnalyticsJob();
  }

  /** Rebuilds item price baselines, then rescores recent releases against them. */
  private async runAnomalyJob(): Promise<void> {
    const busy = this.busyWith();
    if (busy) {
      this.logger.warn(`Skipping anomaly detection - ${busy} is running`);
      return;
    }

    this.isAnomalyRunning = true;
    this.anomalyStatus.status = "running";
    this.anomalyStatus.lastRun = new Date();
    this.anomalyStatus.lastError = null;

    try {
      this.logger.info("Starting anomaly detection...");
      await this.runJobProcess("jobs/detect-anomalies");

      // Drain every new/changed high or critical flag first. Failures are non-fatal:
      // the bounded all-severity lane immediately below, and then its hourly cron,
      // will retry them without waiting for tomorrow's detector.
      const aiRpm = process.env.AI_TRIAGE_RPM || "18";
      await this.runAnomalyAiJob(
        ["--min-rank=3", `--rpm=${aiRpm}`],
        "nightly high/critical",
        false
      );
      await this.runRecentAnomalyAiBatch(false);

      this.anomalyStatus.status = "idle";
      this.anomalyStatus.successfulRuns++;
      this.logger.info("Anomaly detection completed successfully");
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.anomalyStatus.status = "error";
      this.anomalyStatus.lastError = errorMessage;
      this.anomalyStatus.failedRuns++;
      this.logger.error("Anomaly detection failed:", errorMessage);
    } finally {
      this.isAnomalyRunning = false;
    }
  }

  /** Environment-bounded recent queue; defaults to 60 calls (~3.3 min at 18 RPM). */
  private anomalyAiBatchLimit(): number {
    const configured = Number.parseInt(process.env.AI_TRIAGE_BATCH_LIMIT || "60", 10);
    return Number.isInteger(configured) && configured > 0 ? configured : 60;
  }

  private async runRecentAnomalyAiBatch(skipWhenBusy: boolean): Promise<void> {
    const aiRpm = process.env.AI_TRIAGE_RPM || "18";
    await this.runAnomalyAiJob(
      ["--min-rank=1", `--limit=${this.anomalyAiBatchLimit()}`, `--rpm=${aiRpm}`],
      "recent all-severity retry/backfill",
      skipWhenBusy
    );
  }

  /**
   * Serialises all anomaly-AI callers and records their own health independently
   * from statistical detection. Scheduled batches stand down for heavy base jobs
   * and pliego AI so neither Mongo nor the shared model quota is double-booked.
   */
  private async runAnomalyAiJob(args: string[], reason: string, skipWhenBusy: boolean): Promise<void> {
    if (this.isAnomalyAiRunning) {
      this.logger.warn(`Skipping ${reason} AI anomaly triage - already running`);
      return;
    }
    if (skipWhenBusy) {
      const busy = this.busyWith();
      if (busy) {
        this.logger.warn(`Skipping ${reason} AI anomaly triage - ${busy} is running`);
        return;
      }
    }
    if (this.isPliegoSummaryRunning) {
      this.logger.warn(`Skipping ${reason} AI anomaly triage - pliego AI is using the shared model quota`);
      return;
    }

    this.isAnomalyAiRunning = true;
    this.anomalyAiStatus.status = "running";
    this.anomalyAiStatus.lastRun = new Date();
    this.anomalyAiStatus.lastError = null;
    try {
      this.logger.info(`Starting ${reason} AI anomaly triage...`);
      const output = await this.runJobProcess("jobs/score-anomalies-ai", args);
      const summary = output.match(/AI_TRIAGE_SUMMARY candidates=(\d+) scored=(\d+) errors=(\d+)/);
      const errors = summary ? Number.parseInt(summary[3]!, 10) : 0;
      if (errors > 0) {
        const scored = Number.parseInt(summary![2]!, 10);
        this.anomalyAiStatus.status = "error";
        this.anomalyAiStatus.lastError = `${errors} AI request(s) failed after ${scored} successful verdict(s); pending flags will retry automatically`;
        this.anomalyAiStatus.failedRuns++;
        this.logger.warn(`${reason} AI anomaly triage completed partially: ${this.anomalyAiStatus.lastError}`);
        return;
      }
      this.anomalyAiStatus.status = "idle";
      this.anomalyAiStatus.successfulRuns++;
      this.logger.info(`${reason} AI anomaly triage completed successfully`);
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.anomalyAiStatus.status = "error";
      this.anomalyAiStatus.lastError = errorMessage;
      this.anomalyAiStatus.failedRuns++;
      this.logger.error(`${reason} AI anomaly triage failed:`, errorMessage);
    } finally {
      this.isAnomalyAiRunning = false;
    }
  }

  /**
   * Provider × unexplained-anomaly cross-reference: group the flags the AI could not explain
   * (aiVerdict.explainable = 'no') by provider and by buyer into provider_anomaly_stats/summary,
   * which /analytics/proveedores-anomalias reads. Reads anomalies + supplier_patterns and writes its
   * own collections, so it is independent of busyWith(); its own boolean serialises repeat runs.
   */
  private async runCrossProviderJob(): Promise<void> {
    if (this.isCrossProviderRunning) {
      this.logger.warn("Skipping provider cross-reference - already running");
      return;
    }
    this.isCrossProviderRunning = true;
    this.crossProviderStatus.status = "running";
    this.crossProviderStatus.lastRun = new Date();
    this.crossProviderStatus.lastError = null;

    try {
      this.logger.info("Starting provider anomaly cross-reference...");
      await this.runJobProcess("jobs/cross-provider-anomalies");
      this.crossProviderStatus.status = "idle";
      this.crossProviderStatus.successfulRuns++;
      this.logger.info("Provider anomaly cross-reference completed successfully");
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.crossProviderStatus.status = "error";
      this.crossProviderStatus.lastError = errorMessage;
      this.crossProviderStatus.failedRuns++;
      this.logger.error("Provider anomaly cross-reference failed:", errorMessage);
    } finally {
      this.isCrossProviderRunning = false;
    }
  }

  /**
   * Provider × data-load-error cross-reference. Groups the load-error flags (aiVerdict.explainable =
   * 'yes' AND aiVerdict.category ∈ {error-carga, moneda-erronea}) by provider and by organism into
   * provider_load_error_stats/summary, which /analytics/proveedores-errores-carga reads. Reads
   * anomalies + supplier_patterns and writes its own collections, so it is independent of busyWith();
   * its own boolean serialises repeat runs.
   */
  private async runLoadErrorProviderJob(): Promise<void> {
    if (this.isLoadErrorProviderRunning) {
      this.logger.warn("Skipping provider load-error cross-reference - already running");
      return;
    }
    this.isLoadErrorProviderRunning = true;
    this.loadErrorProviderStatus.status = "running";
    this.loadErrorProviderStatus.lastRun = new Date();
    this.loadErrorProviderStatus.lastError = null;

    try {
      this.logger.info("Starting provider load-error cross-reference...");
      await this.runJobProcess("jobs/cross-provider-load-errors");
      this.loadErrorProviderStatus.status = "idle";
      this.loadErrorProviderStatus.successfulRuns++;
      this.logger.info("Provider load-error cross-reference completed successfully");
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.loadErrorProviderStatus.status = "error";
      this.loadErrorProviderStatus.lastError = errorMessage;
      this.loadErrorProviderStatus.failedRuns++;
      this.logger.error("Provider load-error cross-reference failed:", errorMessage);
    } finally {
      this.isLoadErrorProviderRunning = false;
    }
  }

  /**
   * Organism-group rollups: aggregate capped spend per buyer.id, fold into the
   * ORGANISM_GROUPS taxonomy, and compute-then-swap into organism_group_stats, which
   * /analytics/organismos + /analytics/intendencias read. Reads releases, writes its own
   * collection, so it is independent of busyWith(); its own boolean serialises repeat runs.
   */
  private async runOrganismGroupJob(): Promise<void> {
    if (this.isOrganismGroupRunning) {
      this.logger.warn("Skipping organism-group refresh - already running");
      return;
    }
    this.isOrganismGroupRunning = true;
    this.organismGroupStatus.status = "running";
    this.organismGroupStatus.lastRun = new Date();
    this.organismGroupStatus.lastError = null;

    try {
      this.logger.info("Starting organism-group refresh...");
      await this.runJobProcess("jobs/refresh-organism-groups");
      this.organismGroupStatus.status = "idle";
      this.organismGroupStatus.successfulRuns++;
      this.logger.info("Organism-group refresh completed successfully");
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.organismGroupStatus.status = "error";
      this.organismGroupStatus.lastError = errorMessage;
      this.organismGroupStatus.failedRuns++;
      this.logger.error("Organism-group refresh failed:", errorMessage);
    } finally {
      this.isOrganismGroupRunning = false;
    }
  }

  /**
   * Product-variant distributions: for each unexplained-anomaly code, sample its award
   * releases, ensure their scraped características are cached, and roll up the matched line's
   * Marca/Presentación/Nombre comercial/etc. into product_variants (compute-then-swap). Reads
   * anomalies + releases + scrapes the gov site, writes its own collection, so it is independent
   * of busyWith(); its own boolean serialises repeat runs.
   */
  private async runProductVariantsJob(): Promise<void> {
    if (this.isProductVariantsRunning) {
      this.logger.warn("Skipping product-variant refresh - already running");
      return;
    }
    this.isProductVariantsRunning = true;
    this.productVariantsStatus.status = "running";
    this.productVariantsStatus.lastRun = new Date();
    this.productVariantsStatus.lastError = null;

    try {
      this.logger.info("Starting product-variant refresh...");
      await this.runJobProcess("jobs/refresh-product-variants");
      this.productVariantsStatus.status = "idle";
      this.productVariantsStatus.successfulRuns++;
      this.logger.info("Product-variant refresh completed successfully");
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.productVariantsStatus.status = "error";
      this.productVariantsStatus.lastError = errorMessage;
      this.productVariantsStatus.failedRuns++;
      this.logger.error("Product-variant refresh failed:", errorMessage);
    } finally {
      this.isProductVariantsRunning = false;
    }
  }

  /**
   * Rebuild every spending-topic rollup (shared/spending-topics.ts). Read-only over
   * `releases`/`open_calls`; writes only `topic_contracts` + `topic_spending`, so it
   * runs on its own guard rather than busyWith().
   */
  private async runTopicSpendingJob(): Promise<void> {
    if (this.isTopicSpendingRunning) {
      this.logger.warn("Topic-spending refresh skipped - already running");
      return;
    }
    this.isTopicSpendingRunning = true;
    this.topicSpendingStatus.status = "running";
    this.topicSpendingStatus.lastRun = new Date();
    this.topicSpendingStatus.lastError = null;

    try {
      this.logger.info("Starting topic-spending refresh...");
      await this.runJobProcess("jobs/refresh-topic-spending");
      this.topicSpendingStatus.status = "idle";
      this.topicSpendingStatus.successfulRuns++;
      this.logger.info("Topic-spending refresh completed successfully");
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.topicSpendingStatus.status = "error";
      this.topicSpendingStatus.lastError = errorMessage;
      this.topicSpendingStatus.failedRuns++;
      this.logger.error("Topic-spending refresh failed:", errorMessage);
    } finally {
      this.isTopicSpendingRunning = false;
    }
  }

  /**
   * Webhook delivery tick: enqueue deliveries for newly-seen tender/anomaly/award
   * events matching active subscriptions, then drain the webhook_deliveries outbox
   * with HMAC-signed POSTs (exponential backoff, auto-disable on repeated failure).
   * Spawned as a child so a slow receiver never blocks the scheduler. Independent
   * (writes its own collection), so it does not consult busyWith().
   */
  private async runWebhooksJob(): Promise<void> {
    if (this.isWebhooksRunning) {
      this.logger.warn("Skipping webhook delivery - already running");
      return;
    }
    this.isWebhooksRunning = true;
    this.webhooksStatus.status = "running";
    this.webhooksStatus.lastRun = new Date();
    this.webhooksStatus.lastError = null;

    try {
      await this.runJobProcess("jobs/webhooks/run");
      this.webhooksStatus.status = "idle";
      this.webhooksStatus.successfulRuns++;
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.webhooksStatus.status = "error";
      this.webhooksStatus.lastError = errorMessage;
      this.webhooksStatus.failedRuns++;
      this.logger.error("Webhook delivery failed:", errorMessage);
    } finally {
      this.isWebhooksRunning = false;
    }
  }

  /**
   * Tender-forecast recurrence rollup: full-collection scan of `releases` inferring per-buyer ×
   * rubro tender cadence/window/confidence, compute-then-swap into tender_forecast (~19k docs,
   * roughly 9–15 minutes). Reads releases, writes its own collection, so it is independent of
   * busyWith(); its own boolean serialises repeat runs.
   */
  private async runTenderForecastJob(): Promise<void> {
    if (this.isTenderForecastRunning) {
      this.logger.warn("Skipping tender-forecast refresh - already running");
      return;
    }
    this.isTenderForecastRunning = true;
    this.tenderForecastStatus.status = "running";
    this.tenderForecastStatus.lastRun = new Date();
    this.tenderForecastStatus.lastError = null;

    try {
      this.logger.info("Starting tender-forecast refresh...");
      await this.runJobProcess("jobs/refresh-tender-forecast");
      this.tenderForecastStatus.status = "idle";
      this.tenderForecastStatus.successfulRuns++;
      this.logger.info("Tender-forecast refresh completed successfully");
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.tenderForecastStatus.status = "error";
      this.tenderForecastStatus.lastError = errorMessage;
      this.tenderForecastStatus.failedRuns++;
      this.logger.error("Tender-forecast refresh failed:", errorMessage);
    } finally {
      this.isTenderForecastRunning = false;
    }
  }

  /**
   * Open-calls pipeline: project new/updated llamados from `releases` into
   * `open_calls`, match newly-opened ones against active watches, and email
   * instant-frequency users. The whole pipeline is one spawned child process.
   */
  private async runOpenCallsJob(): Promise<void> {
    if (this.isOpenCallsRunning) {
      this.logger.warn("Skipping open-calls sync - already running");
      return;
    }
    this.isOpenCallsRunning = true;
    this.openCallsStatus.status = "running";
    this.openCallsStatus.lastRun = new Date();
    this.openCallsStatus.lastError = null;

    try {
      // Primero, los llamados que el feed no publica (Montevideo, ANCAP, OSE…). Si el portal falla,
      // los demás se proyectan y se avisan igual.
      await this.runJobProcess("jobs/sync-portal-releases", ["--calls"]).catch((error) => {
        this.logger.error("Portal calls sync failed:", error instanceof Error ? error : String(error));
      });
      this.logger.info("Starting open-calls sync (project + match + dispatch)...");
      await this.runJobProcess("jobs/sync-open-calls");
      this.openCallsStatus.status = "idle";
      this.openCallsStatus.successfulRuns++;
      this.logger.info("Open-calls sync completed successfully");
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.openCallsStatus.status = "error";
      this.openCallsStatus.lastError = errorMessage;
      this.openCallsStatus.failedRuns++;
      this.logger.error("Open-calls sync failed:", errorMessage);
    } finally {
      this.isOpenCallsRunning = false;
    }
  }

  /** Asienta los aportes que nadie vino a confirmar. Sólo escribe su colección: no consulta busyWith(). */
  private async runSettleDonationsJob(): Promise<void> {
    if (this.isSettleDonationsRunning) {
      this.logger.warn("Skipping donation settling - already running");
      return;
    }
    this.isSettleDonationsRunning = true;
    try {
      await this.runJobProcess("jobs/settle-donations");
    } catch (error) {
      this.logger.error("Donation settling failed:", error instanceof Error ? error : String(error));
    } finally {
      this.isSettleDonationsRunning = false;
    }
  }

  /** Daily deadline reminders for saved calls approaching their close date. */
  private async runInfoRequestsJob(args: string[]): Promise<void> {
    if (this.isInfoRequestsRunning) {
      this.logger.warn("Skipping information requests - already running");
      return;
    }
    this.isInfoRequestsRunning = true;
    try {
      await this.runJobProcess("jobs/info-requests", args);
    } catch (error) {
      this.logger.error("Information requests failed:", error instanceof Error ? error : String(error));
    } finally {
      this.isInfoRequestsRunning = false;
    }
  }

  private async runRemindersJob(): Promise<void> {
    if (this.isRemindersRunning) {
      this.logger.warn("Skipping reminders - already running");
      return;
    }
    this.isRemindersRunning = true;
    this.remindersStatus.status = "running";
    this.remindersStatus.lastRun = new Date();
    this.remindersStatus.lastError = null;

    try {
      this.logger.info("Starting deadline reminders...");
      await this.runJobProcess("jobs/deadline-reminders");
      this.remindersStatus.status = "idle";
      this.remindersStatus.successfulRuns++;
      this.logger.info("Deadline reminders completed successfully");
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.remindersStatus.status = "error";
      this.remindersStatus.lastError = errorMessage;
      this.remindersStatus.failedRuns++;
      this.logger.error("Deadline reminders failed:", errorMessage);
    } finally {
      this.isRemindersRunning = false;
    }
  }

  /** Daily digest email for frequency:'daily' users. */
  private async runDigestJob(): Promise<void> {
    if (this.isDigestRunning) {
      this.logger.warn("Skipping digest - already running");
      return;
    }
    this.isDigestRunning = true;
    this.digestStatus.status = "running";
    this.digestStatus.lastRun = new Date();
    this.digestStatus.lastError = null;

    try {
      this.logger.info("Starting alert digest...");
      await this.runJobProcess("jobs/alert-digest");
      this.digestStatus.status = "idle";
      this.digestStatus.successfulRuns++;
      this.logger.info("Alert digest completed successfully");
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.digestStatus.status = "error";
      this.digestStatus.lastError = errorMessage;
      this.digestStatus.failedRuns++;
      this.logger.error("Alert digest failed:", errorMessage);
    } finally {
      this.isDigestRunning = false;
    }
  }

  /** Publishes and delivers the previous completed week's public issue. */
  /**
   * La nota diaria.
   *
   * COMPARTE LA CUOTA DE MODELOS con la triage de anomalías y con los resúmenes de pliego. Las
   * tres pegan contra las mismas claves gratuitas, y el límite es POR MODELO POR PROYECTO: si
   * corren juntas se banquean modelos entre sí y las tres terminan degradadas. Por eso este
   * trabajo consulta esas dos guardas antes de arrancar, aunque escriba en su propia colección
   * y no toque `releases`.
   */
  private async runDailyInvestigationJob(): Promise<void> {
    if (this.isDailyInvestigationRunning) {
      this.logger.warn("Skipping daily investigation - already running");
      return;
    }
    if (this.isAnomalyAiRunning || this.isPliegoSummaryRunning) {
      this.logger.warn("Skipping daily investigation - another job is using the shared model quota");
      return;
    }
    this.isDailyInvestigationRunning = true;
    this.dailyInvestigationStatus.status = "running";
    this.dailyInvestigationStatus.lastRun = new Date();
    this.dailyInvestigationStatus.lastError = null;

    try {
      this.logger.info("Starting daily investigation...");
      await this.runJobProcess("jobs/daily-investigation");
      this.dailyInvestigationStatus.status = "idle";
      this.dailyInvestigationStatus.successfulRuns++;
      this.logger.info("Daily investigation completed successfully");
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.dailyInvestigationStatus.status = "error";
      this.dailyInvestigationStatus.lastError = errorMessage;
      this.dailyInvestigationStatus.failedRuns++;
      this.logger.error("Daily investigation failed:", errorMessage);
    } finally {
      this.isDailyInvestigationRunning = false;
    }
  }

  /** La edición diaria. Sin nota publicada del día termina sin mandar nada. */
  private async runDailyNewsletterJob(): Promise<void> {
    if (this.isDailyNewsletterRunning) {
      this.logger.warn("Skipping daily newsletter - already running");
      return;
    }
    this.isDailyNewsletterRunning = true;
    this.dailyNewsletterStatus.status = "running";
    this.dailyNewsletterStatus.lastRun = new Date();
    this.dailyNewsletterStatus.lastError = null;

    try {
      this.logger.info("Starting daily newsletter...");
      await this.runJobProcess("jobs/daily-newsletter");
      this.dailyNewsletterStatus.status = "idle";
      this.dailyNewsletterStatus.successfulRuns++;
      this.logger.info("Daily newsletter completed successfully");
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.dailyNewsletterStatus.status = "error";
      this.dailyNewsletterStatus.lastError = errorMessage;
      this.dailyNewsletterStatus.failedRuns++;
      this.logger.error("Daily newsletter failed:", errorMessage);
    } finally {
      this.isDailyNewsletterRunning = false;
    }
  }

  private async runNewsletterJob(): Promise<void> {
    if (this.isNewsletterRunning) {
      this.logger.warn("Skipping weekly newsletter - already running");
      return;
    }
    this.isNewsletterRunning = true;
    this.newsletterStatus.status = "running";
    this.newsletterStatus.lastRun = new Date();
    this.newsletterStatus.lastError = null;

    try {
      this.logger.info("Starting weekly newsletter...");
      await this.runJobProcess("jobs/weekly-newsletter");
      this.newsletterStatus.status = "idle";
      this.newsletterStatus.successfulRuns++;
      this.logger.info("Weekly newsletter completed successfully");
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.newsletterStatus.status = "error";
      this.newsletterStatus.lastError = errorMessage;
      this.newsletterStatus.failedRuns++;
      this.logger.error("Weekly newsletter failed:", errorMessage);
    } finally {
      this.isNewsletterRunning = false;
    }
  }

  /**
   * Imports the SICE/CUBS article catalog (ACCE open data) into sice_catalog +
   * sice_rubro. Self-skips when the source TGZ is unchanged unless `force`.
   */
  private async runCatalogImportJob(force = false): Promise<void> {
    if (this.isCatalogRunning) {
      this.logger.warn("Skipping catalog import - already running");
      return;
    }
    this.isCatalogRunning = true;
    this.catalogStatus.status = "running";
    this.catalogStatus.lastRun = new Date();
    this.catalogStatus.lastError = null;

    try {
      this.logger.info("Starting SICE catalog import...");
      await this.runJobProcess("jobs/import-sice-catalog", force ? ["--force"] : []);
      this.catalogStatus.status = "idle";
      this.catalogStatus.successfulRuns++;
      this.logger.info("SICE catalog import completed successfully");
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      this.catalogStatus.status = "error";
      this.catalogStatus.lastError = errorMessage;
      this.catalogStatus.failedRuns++;
      this.logger.error("SICE catalog import failed:", errorMessage);
    } finally {
      this.isCatalogRunning = false;
    }
  }

  public start(port: number = 3002): void {
    this.app.listen(port, () => {
      this.logger.info(`Cron server started on port ${port}`);
      this.logger.info("Health endpoint: http://localhost:" + port + "/health");
      this.logger.info("Cron status endpoint: http://localhost:" + port + "/cron/status");
      this.logger.info("Manual trigger endpoint: GET/POST http://localhost:" + port + "/cron/trigger");
      // Sólo en producción: un cronserver de desarrollo no recalcula nada por arrancar.
      if (process.env.NODE_ENV === "production") setTimeout(() => {
        this.resumeAnalytics().catch((error) => this.logger.error("Could not resume the analytics refresh:", error));
      }, RESUME_DELAY_MS);
    });
  }
}

// Antes de lanzar tareas: cada una hereda el límite.
disableCoreDumps();

// Create and start the server
const cronServer = new CronServer();
const port = parseInt(process.env.CRON_SERVER_PORT || "3002");
cronServer.start(port);

export default CronServer;
