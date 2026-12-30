import { ChevronRight } from 'lucide-react';
import { DropdownMenu as Menu } from 'radix-ui';
import { cn } from 'cn';

export const DropdownMenu = Menu.Root;
export const DropdownMenuTrigger = Menu.Trigger;
export function DropdownMenuContent({ className, ...props }) {
  return <Menu.Portal><Menu.Content sideOffset={6} align="start" collisionPadding={12} className={cn(box, className)} {...props} /></Menu.Portal>;
}
// As wide as its longest line, so that names aren't cut or broken. Only the window itself limits it.
const box = 'z-50 w-max min-w-52 max-w-[calc(100vw-1.5rem)] max-h-(--radix-dropdown-menu-content-available-height) overflow-y-auto rounded-lg border border-input bg-popover p-1.5 text-popover-foreground shadow-lg data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[side=bottom]:slide-in-from-top-2 data-[side=top]:slide-in-from-bottom-2 data-[side=right]:slide-in-from-left-2';
const item = 'flex min-h-9 cursor-default items-center gap-3 rounded-md px-3 py-1.5 outline-hidden select-none data-disabled:opacity-50 data-highlighted:bg-accent data-highlighted:text-accent-foreground data-[state=open]:bg-accent [&_svg]:size-4 [&_svg]:shrink-0';
export const DropdownMenuItem = ({ className, ...props }) => <Menu.Item className={cn(item, className)} {...props} />;
export const DropdownMenuSeparator = ({ className, ...props }) => <Menu.Separator className={cn('-mx-1.5 my-1.5 h-px bg-border', className)} {...props} />;

/** A menu in the menu, for what's needed less often. */
export const DropdownMenuMore = ({ label, children }) => (
  <Menu.Sub><Menu.SubTrigger className={item}>{label}<ChevronRight className="ml-auto" aria-hidden="true" /></Menu.SubTrigger><Menu.Portal><Menu.SubContent sideOffset={8} alignOffset={-7} collisionPadding={12} className={box}>{children}</Menu.SubContent></Menu.Portal></Menu.Sub>
);
