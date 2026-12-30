# Another program's window that files can be dropped on. It drags whatever is at one place of the screen onto itself with the real mouse,
# and prints the files that Windows gives it, along with what's in them.
param([int]$FromX, [int]$FromY)
Add-Type -ReferencedAssemblies System.Windows.Forms, System.Drawing -TypeDefinition @'
using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;
public class Target : Form {
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern void mouse_event(uint what, int x, int y, uint data, UIntPtr extra);
  static void Move(int x, int y) { SetCursorPos(x, y); mouse_event(1, 0, 0, 0, UIntPtr.Zero); Thread.Sleep(40); }
  public Target(int fromX, int fromY) {
    Text = "Drop here"; TopMost = true; AllowDrop = true; StartPosition = FormStartPosition.Manual;
    var screen = Screen.PrimaryScreen.WorkingArea;
    SetBounds(screen.Right - 260, screen.Bottom - 220, 240, 200);
    DragEnter += (s, e) => { Console.WriteLine("over " + string.Join(",", e.Data.GetFormats(false))); e.Effect = DragDropEffects.Copy; };
    DragOver += (s, e) => { e.Effect = DragDropEffects.Copy; };
    DragDrop += (s, e) => {
      var files = e.Data.GetData(DataFormats.FileDrop) as string[];
      if (files == null) Console.WriteLine("nothing");
      else foreach (var file in files) Console.WriteLine("got " + Path.GetFileName(file) + "|" + File.ReadAllText(file));
      BeginInvoke(new Action(Close));
    };
    Shown += (s, e) => new Thread(() => {
      int x = Left + 120, y = Top + 110;
      Thread.Sleep(800);
      Move(fromX, fromY);
      mouse_event(2, 0, 0, 0, UIntPtr.Zero);
      Thread.Sleep(150);
      for (int i = 1; i <= 25; i++) Move(fromX + (x - fromX) * i / 25, fromY + (y - fromY) * i / 25);
      Thread.Sleep(600);
      mouse_event(4, 0, 0, 0, UIntPtr.Zero);
      Thread.Sleep(20000);
      if (!IsDisposed) BeginInvoke(new Action(Close));
    }) { IsBackground = true }.Start();
  }
}
'@
[System.Windows.Forms.Application]::Run((New-Object Target $FromX, $FromY))
