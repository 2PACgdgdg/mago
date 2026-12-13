import { DATA_INVENTORY, type PrivacySummary } from '@shared/privacy';
import { AuditLog, UserRepo } from '../auth/user-repo';
import { HistoryRepo } from '../actions/history-repo';
import type { Db } from '../db/database';
import { MeasurementRepo } from '../monitor/measurement-repo';
import { ConsentRepo } from '../net/network-service';
import { PatchCacheRepo } from '../patchnotes/cache-repo';
import { ScanRepo } from '../scan/scan-repo';
import { UpgradeRunRepo } from '../updates/upgrade-repo';

function networkMode(official: boolean, tools: boolean): PrivacySummary['networkRequests'] {
  if (official && tools) return 'official-sources-and-microsoft-tools';
  if (official) return 'official-sources-only';
  return tools ? 'microsoft-tools-only' : 'off';
}

export interface DataLocations {
  dataDir: string;
  databaseFile: string;
}

/** Resumo e exportação dos dados da conta (transparência e portabilidade). */
export class UserDataService {
  private readonly users: UserRepo;
  private readonly audit: AuditLog;
  private readonly scans: ScanRepo;
  private readonly history: HistoryRepo;
  private readonly measurements: MeasurementRepo;
  private readonly consent: ConsentRepo;
  private readonly patchCache: PatchCacheRepo;
  private readonly upgradeRuns: UpgradeRunRepo;

  constructor(
    private readonly db: Db,
    private readonly where: DataLocations
  ) {
    this.users = new UserRepo(db);
    this.audit = new AuditLog(db);
    this.scans = new ScanRepo(db);
    this.history = new HistoryRepo(db);
    this.measurements = new MeasurementRepo(db);
    this.consent = new ConsentRepo(db);
    this.patchCache = new PatchCacheRepo(db);
    this.upgradeRuns = new UpgradeRunRepo(db);
  }

  summary(userId: string): PrivacySummary | null {
    const user = this.users.findById(userId);
    if (!user) return null;
    return {
      dataDir: this.where.dataDir,
      databaseFile: this.where.databaseFile,
      accountCreatedAt: user.created_at,
      auditEventCount: this.audit.count(userId),
      inventory: DATA_INVENTORY,
      telemetry: 'none',
      networkRequests: networkMode(this.consent.enabled(userId), this.consent.toolsEnabled(userId))
    };
  }

  /** Tudo o que existe sobre a conta, exceto hashes de senha e de recuperação. */
  exportData(userId: string): object | null {
    const user = this.users.findById(userId);
    if (!user) return null;
    const settings = this.db
      .prepare('SELECT key, value FROM user_settings WHERE user_id = ? ORDER BY key')
      .all(userId);
    return {
      exportedAt: new Date().toISOString(),
      account: {
        id: user.id,
        email: user.email,
        displayName: user.display_name,
        createdAt: new Date(user.created_at).toISOString(),
        lastLoginAt: user.last_login_at === null ? null : new Date(user.last_login_at).toISOString()
      },
      settings,
      hardwareScans: this.scans.all(userId),
      optimizationRuns: this.history.all(userId),
      performanceMeasurements: this.measurements.list(userId),
      patchNotesCache: this.patchCache.all(userId),
      lastProgramUpdate: this.upgradeRuns.all(userId)[0] ?? null,
      securityEvents: this.audit.list(userId).map((e) => ({
        at: new Date(e.at).toISOString(),
        event: e.event,
        detail: e.detail
      })),
      notIncluded: 'Os hashes de senha e de código de recuperação não são exportados.'
    };
  }
}
