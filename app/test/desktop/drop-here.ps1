# Another program's window that files can be dropped on. It drags whatever is at one place of the screen onto itself with the real mouse,
# and prints the files that Windows gives it, along with what's in them. Like Windows Explorer, it says that it can wait for the files,
# and asks for them after the drop. Programs that don't do that get nothing from Chromium.
param([int]$FromX, [int]$FromY)
Add-Type -ReferencedAssemblies System.Windows.Forms, System.Drawing -TypeDefinition @'
using System;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;
[ComImport, Guid("3D8B0590-F691-11d2-8EA9-006097DF5BD4"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IWaits {
  void SetAsyncMode([MarshalAs(UnmanagedType.Bool)] bool on);
  void GetAsyncMode([MarshalAs(UnmanagedType.Bool)] out bool on);
  void StartOperation(IntPtr none);
  void InOperation([MarshalAs(UnmanagedType.Bool)] out bool on);
  void EndOperation(int result, IntPtr none, uint effect);
}
public class Target : Form {
  // Windows Forms hides the object of the other program inside its own.
  static object Hidden(object from, string name) {
    var all = BindingFlags.Instance | BindingFlags.NonPublic | BindingFlags.Public;
    var field = from.GetType().GetField(name, all);
    return field == null ? null : field.GetValue(from);
  }
  void Take(IDataObject data, IWaits waits) {
    try {
      var files = data.GetData(DataFormats.FileDrop) as string[];
      if (files == null) {
        // Why it's nothing, in the words of the other side.
        var format = new System.Runtime.InteropServices.ComTypes.FORMATETC { cfFormat = 15, dwAspect = System.Runtime.InteropServices.ComTypes.DVASPECT.DVASPECT_CONTENT, lindex = -1, tymed = System.Runtime.InteropServices.ComTypes.TYMED.TYMED_HGLOBAL };
        System.Runtime.InteropServices.ComTypes.STGMEDIUM medium;
        try { ((System.Runtime.InteropServices.ComTypes.IDataObject)Hidden(Hidden(data, "innerData"), "innerData")).GetData(ref format, out medium); Console.WriteLine("nothing, then something " + medium.tymed); }
        catch (Exception err) { Console.WriteLine("nothing " + err.Message); }
      }
      else foreach (var file in files) Console.WriteLine("got " + Path.GetFileName(file) + "|" + File.ReadAllText(file));
      if (waits != null) waits.EndOperation(0, IntPtr.Zero, 1);
    } catch (Exception err) { Console.WriteLine("failed " + err); }
    Close();
  }
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern void mouse_event(uint what, int x, int y, uint data, UIntPtr extra);
  static void Go(int x, int y) { SetCursorPos(x, y); mouse_event(1, 0, 0, 0, UIntPtr.Zero); Thread.Sleep(40); }
  public Target(int fromX, int fromY) {
    Text = "Drop here"; TopMost = true; AllowDrop = true; StartPosition = FormStartPosition.Manual;
    var screen = Screen.PrimaryScreen.WorkingArea;
    SetBounds(screen.Right - 260, screen.Bottom - 220, 240, 200);
    DragEnter += (s, e) => { Console.WriteLine("over " + string.Join(",", e.Data.GetFormats(false))); e.Effect = DragDropEffects.Copy; };
    DragOver += (s, e) => { e.Effect = DragDropEffects.Copy; };
    DragDrop += (s, e) => {
      var data = e.Data;
      IWaits waits = null;
      try { waits = Hidden(Hidden(data, "innerData"), "innerData") as IWaits; } catch (Exception err) { Console.WriteLine("failed " + err.Message); }
      bool can = false;
      if (waits != null) waits.GetAsyncMode(out can);
      Console.WriteLine("waits " + can);
      if (can) waits.StartOperation(IntPtr.Zero); else waits = null;
      e.Effect = DragDropEffects.Copy;
      BeginInvoke(new Action(() => Take(data, waits)));
    };
    Shown += (s, e) => new Thread(() => {
      int x = Left + 120, y = Top + 110;
      Thread.Sleep(800);
      Go(fromX, fromY);
      mouse_event(2, 0, 0, 0, UIntPtr.Zero);
      Thread.Sleep(150);
      for (int i = 1; i <= 25; i++) Go(fromX + (x - fromX) * i / 25, fromY + (y - fromY) * i / 25);
      Thread.Sleep(600);
      mouse_event(4, 0, 0, 0, UIntPtr.Zero);
      Thread.Sleep(20000);
      if (!IsDisposed) BeginInvoke(new Action(Close));
    }) { IsBackground = true }.Start();
  }
}
'@
[System.Windows.Forms.Application]::Run((New-Object Target $FromX, $FromY))
