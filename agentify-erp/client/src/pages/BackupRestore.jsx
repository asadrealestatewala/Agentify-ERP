// Settings > Backup & Restore: the workspace's full backup (every record and file in one zip) and restoring from one.
import { PageHead, Card } from '../components/ui.jsx';
import WorkspaceBackup from '../components/WorkspaceBackup.jsx';
import { useAuth } from '../context.jsx';

export default function BackupRestore() {
  const { user } = useAuth();
  return (
    <div className="stack" style={{ maxWidth: 860 }}>
      <PageHead title="Backup & Restore" sub="Download everything in your workspace as one file, and bring it back if you ever need to" />
      {user?.isSuper ? <WorkspaceBackup base="/api/workspace-backup" title="Full workspace backup" /> : (
        <Card title="Full workspace backup"><p className="muted" style={{ margin: 0 }}>Only a Super Admin of this workspace can make or restore a full backup. Ask your Super Admin.</p></Card>
      )}
    </div>
  );
}
