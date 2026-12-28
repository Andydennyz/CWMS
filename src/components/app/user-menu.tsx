import { Link } from "@tanstack/react-router";
import { LogOut, Shield } from "lucide-react";
import { useWorkspace } from "./workspace-context.ts";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar.tsx";
import { Button } from "@/components/ui/button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu.tsx";
import { useAuth } from "@/hooks/use-auth.ts";

export default function UserMenu() {
  const { employee, roleName } = useWorkspace();
  const { user, signOut } = useAuth();
  const initials = employee.fullName
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");
  const canAccessPlatformAdmin = [
    "andywesonga@gmail.com",
    "andywesonga43@gmail.com",
  ].includes(user?.email?.trim().toLowerCase() ?? "");

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="ghost" size="icon" aria-label="Your account" />}
      >
        <Avatar className="size-7">
          <AvatarImage src={user?.profilePictureUrl ?? undefined} alt="" />
          <AvatarFallback className="text-xs">{initials}</AvatarFallback>
        </Avatar>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuGroup>
          <DropdownMenuLabel>
            <span className="block truncate text-foreground">{employee.fullName}</span>
            <span className="block truncate font-normal">{user?.email || roleName}</span>
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        {canAccessPlatformAdmin ? (
          <>
            <DropdownMenuItem render={<Link to="/platform-admin" />}>
              <Shield />
              Platform admin
            </DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        ) : null}
        <DropdownMenuItem onClick={() => void signOut()}>
          <LogOut />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
