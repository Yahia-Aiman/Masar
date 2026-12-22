using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace MasarDesktop
{
    static class Program
    {
        private const string APP_URL = "http://127.0.0.1:47821";
        private static Process _serverProc;
        private static NotifyIcon _trayIcon;
        private static System.Windows.Forms.Timer _pollTimer;
        private static string _rootDir;
        private static bool _exiting = false;
        private static readonly object _serverLock = new object();

        static bool EnsureServerRunning()
        {
            if (IsServerAlive()) return true;
            lock (_serverLock)
            {
                if (IsServerAlive()) return true;
                return StartPythonBackend();
            }
        }

        [STAThread]
        static void Main(string[] args)
        {
            bool startMinimized = false;
            foreach (string a in args)
            {
                if (string.Equals(a, "--minimized", StringComparison.OrdinalIgnoreCase))
                    startMinimized = true;
            }

            _rootDir = AppDomain.CurrentDomain.BaseDirectory;

            bool createdNew;
            using (Mutex mutex = new Mutex(true, "MasarDesktopSingleInstance_47821", out createdNew))
            {
                if (!createdNew)
                {
                    // Already running in tray -> make sure backend is alive before opening window!
                    EnsureServerRunning();
                    OpenDesktopWindow();
                    return;
                }

                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);

                if (!IsServerAlive())
                {
                    if (!StartPythonBackend())
                    {
                        MessageBox.Show(
                            "تعذر تشغيل خادم مسار المحلي (Python).\nتأكد من تثبيت Python 3 على الجهاز أو شغّل ملف ابدأ-مسار.bat.",
                            "مسار - خطأ في التشغيل",
                            MessageBoxButtons.OK,
                            MessageBoxIcon.Error
                        );
                        return;
                    }
                }

                SetupSystemTray();

                if (!startMinimized)
                {
                    OpenDesktopWindow();
                }

                _pollTimer = new System.Windows.Forms.Timer();
                _pollTimer.Interval = 8000;
                _pollTimer.Tick += (s, e) => PollNotifications();
                _pollTimer.Start();

                Application.ApplicationExit += (s, e) => Cleanup();
                Application.Run();
            }
        }

        static string FindPythonExecutable()
        {
            var candidates = new List<string>();

            // Check bundled portable Python first for zero-setup friend distributions
            string bundledPyw = Path.Combine(_rootDir, "python", "pythonw.exe");
            string bundledPy = Path.Combine(_rootDir, "python", "python.exe");
            if (File.Exists(bundledPyw)) return bundledPyw;
            if (File.Exists(bundledPy)) return bundledPy;

            string localApp = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);

            // Check specific installed Python 3.x folders first (pythonw avoids console flash)
            string pyBase = Path.Combine(localApp, "Python");
            if (Directory.Exists(pyBase))
            {
                try
                {
                    foreach (string dir in Directory.GetDirectories(pyBase))
                    {
                        candidates.Add(Path.Combine(dir, "pythonw.exe"));
                        candidates.Add(Path.Combine(dir, "python.exe"));
                    }
                }
                catch { }
            }

            string progPy = Path.Combine(localApp, "Programs", "Python");
            if (Directory.Exists(progPy))
            {
                try
                {
                    foreach (string dir in Directory.GetDirectories(progPy))
                    {
                        candidates.Add(Path.Combine(dir, "pythonw.exe"));
                        candidates.Add(Path.Combine(dir, "python.exe"));
                    }
                }
                catch { }
            }

            foreach (string c in candidates)
            {
                if (File.Exists(c)) return c;
            }

            // Fallback to PATH
            string pathEnv = Environment.GetEnvironmentVariable("PATH") ?? "";
            foreach (string folder in pathEnv.Split(';'))
            {
                if (string.IsNullOrWhiteSpace(folder)) continue;
                try
                {
                    string pw = Path.Combine(folder.Trim(), "pythonw.exe");
                    if (File.Exists(pw) && !pw.Contains("WindowsApps")) return pw;
                    string p = Path.Combine(folder.Trim(), "python.exe");
                    if (File.Exists(p) && !p.Contains("WindowsApps")) return p;
                }
                catch { }
            }

            return "python.exe";
        }

        static bool StartPythonBackend()
        {
            string serverScript = Path.Combine(_rootDir, "app", "masar_server.py");
            if (!File.Exists(serverScript)) return false;

            string pyExe = FindPythonExecutable();
            try
            {
                var psi = new ProcessStartInfo
                {
                    FileName = pyExe,
                    Arguments = "\"" + serverScript + "\"",
                    WorkingDirectory = _rootDir,
                    UseShellExecute = false,
                    CreateNoWindow = true,
                    WindowStyle = ProcessWindowStyle.Hidden
                };
                _serverProc = Process.Start(psi);

                // Wait up to 7 seconds for server health check
                for (int i = 0; i < 35; i++)
                {
                    if (IsServerAlive()) return true;
                    Thread.Sleep(200);
                }
            }
            catch { }
            return IsServerAlive();
        }

        static bool IsServerAlive()
        {
            try
            {
                var req = (HttpWebRequest)WebRequest.Create(APP_URL + "/api/health");
                req.Timeout = 1000;
                using (var resp = (HttpWebResponse)req.GetResponse())
                {
                    return resp.StatusCode == HttpStatusCode.OK;
                }
            }
            catch
            {
                return false;
            }
        }

        static void OpenDesktopWindow()
        {
            EnsureServerRunning();
            string profileDir = Path.Combine(_rootDir, "data", "app_window_profile");
            Directory.CreateDirectory(profileDir);

            string[] browserCandidates = new string[]
            {
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), @"Microsoft\Edge\Application\msedge.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), @"Microsoft\Edge\Application\msedge.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), @"Google\Chrome\Application\chrome.exe"),
                Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), @"Google\Chrome\Application\chrome.exe")
            };

            foreach (string browser in browserCandidates)
            {
                if (File.Exists(browser))
                {
                    try
                    {
                        var psi = new ProcessStartInfo
                        {
                            FileName = browser,
                            Arguments = string.Format("--app={0} --user-data-dir=\"{1}\" --window-size=1366,768 --no-first-run --no-default-browser-check", APP_URL, profileDir),
                            UseShellExecute = false
                        };
                        Process.Start(psi);
                        return;
                    }
                    catch { }
                }
            }

            // Ultimate fallback: default browser
            try { Process.Start(APP_URL); } catch { }
        }

        static void SetupSystemTray()
        {
            Icon appIcon = SystemIcons.Application;
            string icoPath = Path.Combine(_rootDir, "app", "assets", "masar.ico");
            if (File.Exists(icoPath))
            {
                try { appIcon = new Icon(icoPath); } catch { }
            }

            var menu = new ContextMenuStrip();

            var openItem = new ToolStripMenuItem("فتح برنامج مسار (Open Masar)");
            openItem.Font = new Font(openItem.Font, FontStyle.Bold);
            openItem.Click += (s, e) => OpenDesktopWindow();

            var testItem = new ToolStripMenuItem("اختبار التنبيهات (Test Notification)");
            testItem.Click += (s, e) => TriggerTestNotification();

            var sep = new ToolStripSeparator();

            var exitItem = new ToolStripMenuItem("إغلاق مسار نهائياً (Exit)");
            exitItem.Click += (s, e) =>
            {
                Cleanup();
                Application.Exit();
            };

            menu.Items.Add(openItem);
            menu.Items.Add(testItem);
            menu.Items.Add(sep);
            menu.Items.Add(exitItem);

            _trayIcon = new NotifyIcon
            {
                Icon = appIcon,
                Text = "مسار | Masar — التنبيهات شغالة",
                ContextMenuStrip = menu,
                Visible = true
            };

            _trayIcon.DoubleClick += (s, e) => OpenDesktopWindow();
            _trayIcon.BalloonTipClicked += (s, e) => OpenDesktopWindow();
        }

        static void TriggerTestNotification()
        {
            if (_trayIcon != null)
            {
                _trayIcon.ShowBalloonTip(
                    6000,
                    "مسار — التنبيهات شغالة",
                    "البرنامج يعمل في الخلفية وسيذكّرك بكل مواعيدك في وقتها!",
                    ToolTipIcon.Info
                );
            }
        }

        static void PollNotifications()
        {
            if (_exiting) return;
            ThreadPool.QueueUserWorkItem(_ =>
            {
                try
                {
                    using (var client = new WebClient())
                    {
                        client.Encoding = Encoding.UTF8;
                        string json = client.DownloadString(APP_URL + "/api/desktop/notifications?consumer=tray");
                        var serializer = new JavaScriptSerializer();
                        var data = serializer.Deserialize<Dictionary<string, object>>(json);
                        if (data == null || !data.ContainsKey("notifications")) return;
                        var list = data["notifications"] as System.Collections.ArrayList;
                        if (list == null || list.Count == 0) return;

                        foreach (var obj in list)
                        {
                            var n = obj as Dictionary<string, object>;
                            if (n == null) continue;
                            string title = n.ContainsKey("title") ? Convert.ToString(n["title"]) : "مسار";
                            string body = n.ContainsKey("body") ? Convert.ToString(n["body"]) : "";
                            bool urgent = n.ContainsKey("urgent") && Convert.ToBoolean(n["urgent"]);
                            if (_trayIcon != null)
                            {
                                _trayIcon.ShowBalloonTip(
                                    9000,
                                    string.IsNullOrEmpty(title) ? "مسار" : title,
                                    string.IsNullOrEmpty(body) ? "لديك موعد قريب" : body,
                                    urgent ? ToolTipIcon.Warning : ToolTipIcon.Info
                                );
                            }
                        }
                    }
                }
                catch
                {
                    if (!_exiting && !IsServerAlive())
                    {
                        EnsureServerRunning();
                    }
                }
            });
        }

        static void Cleanup()
        {
            if (_exiting) return;
            _exiting = true;
            try
            {
                if (_pollTimer != null) _pollTimer.Stop();
                if (_trayIcon != null)
                {
                    _trayIcon.Visible = false;
                    _trayIcon.Dispose();
                }
            }
            catch { }

            try
            {
                var req = (HttpWebRequest)WebRequest.Create(APP_URL + "/api/system/shutdown");
                req.Method = "POST";
                req.Timeout = 800;
                req.ContentLength = 0;
                using (req.GetResponse()) { }
            }
            catch { }

            try
            {
                if (_serverProc != null && !_serverProc.HasExited)
                {
                    _serverProc.Kill();
                }
            }
            catch { }
        }
    }
}
