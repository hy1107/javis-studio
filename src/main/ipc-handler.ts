export interface DesktopActionFrame {
  url: string;
}

export interface DesktopActionSender {
  mainFrame: DesktopActionFrame | null;
}

export interface DesktopActionEvent {
  sender: DesktopActionSender;
  senderFrame: DesktopActionFrame | null;
}

export interface OpenDialogResult {
  canceled: boolean;
  filePaths: string[];
}

export interface DesktopActionDeps<TWindow = unknown> {
  fromWebContents: (sender: DesktopActionSender) => TWindow | null;
  mkdirSync: (dir: string, options: { recursive: boolean }) => unknown;
  openPath: (dir: string) => Promise<string>;
  showOpenDialog: (
    win: TWindow,
    options: { title: string; properties: ('openDirectory' | 'createDirectory')[]; buttonLabel: string },
  ) => Promise<OpenDialogResult>;
}

export function createDesktopActionHandler<TWindow = unknown>(
  port: number,
  data: string,
  deps: DesktopActionDeps<TWindow>,
) {
  const origin = 'http://127.0.0.1:' + port;
  return async (event: DesktopActionEvent, action: unknown) => {
    const frame = event.senderFrame;
    const win = deps.fromWebContents(event.sender);
    let sameOrigin = false;
    if (frame) {
      try {
        sameOrigin = new URL(frame.url).origin === origin;
      } catch {
        sameOrigin = false;
      }
    }
    if (!win || !frame || frame !== event.sender.mainFrame || !sameOrigin) {
      throw new Error('來源無效');
    }
    switch (action) {
      case 'info':
        return { app: 'desktop', dataDir: data, canReveal: true };
      case 'reveal': {
        deps.mkdirSync(data, { recursive: true });
        const error = await deps.openPath(data);
        if (error) throw new Error(error);
        return { ok: true };
      }
      case 'backup': {
        const result = await deps.showOpenDialog(win, {
          title: '選擇備份資料夾',
          properties: ['openDirectory', 'createDirectory'],
          buttonLabel: '備份到這裡',
        });
        return result.canceled ? { canceled: true } : { path: result.filePaths[0] };
      }
      case 'nlm': {
        const result = await deps.showOpenDialog(win, {
          title: '選擇 NotebookLM 素材包要存的資料夾',
          properties: ['openDirectory', 'createDirectory'],
          buttonLabel: '存到這裡',
        });
        return result.canceled ? { canceled: true } : { path: result.filePaths[0] };
      }
      default:
        throw new Error('不支援的操作');
    }
  };
}
