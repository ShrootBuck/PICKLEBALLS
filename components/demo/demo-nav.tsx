"use client";
import { CalendarCheck, LayoutList, Users } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

const links = [
  { href: "/demo", label: "Circle feed", icon: LayoutList },
  { href: "/demo/today", label: "Today", icon: CalendarCheck },
  { href: "/demo/crew", label: "Members", icon: Users },
];
export function DemoNav() {
  const path = usePathname();
  return (
    <nav className="demo-nav" aria-label="Demo circle">
      {links.map(({ href, label, icon: Icon }) => (
        <Link
          key={href}
          href={href}
          aria-current={
            path === href ||
            (href === "/demo" && path.startsWith("/demo/posts/"))
              ? "page"
              : undefined
          }
        >
          <Icon size={16} />
          {label}
        </Link>
      ))}
    </nav>
  );
}
