import { ChevronRight, type LucideIcon } from "lucide-react";
import Link from "next/link";
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item";

export type AttentionItem = {
  key: string;
  href: string;
  icon: LucideIcon;
  title: string;
  description: string;
};

export function AttentionList({ items }: { items: AttentionItem[] }) {
  if (!items.length) return null;
  return (
    <Card
      role="region"
      aria-labelledby="today-attention"
      className="today-panel"
    >
      <CardHeader>
        <CardTitle>
          <h2 id="today-attention">Needs your attention</h2>
        </CardTitle>
        <CardAction className="font-mono text-xs tabular-nums text-muted-foreground">
          {items.length}
        </CardAction>
      </CardHeader>
      <CardContent className="px-2">
        <ul className="flex flex-col gap-1">
          {items.map((item) => (
            <li key={item.key}>
              <Item render={<Link href={item.href} />}>
                <ItemMedia variant="icon" className="attention-icon">
                  <item.icon />
                </ItemMedia>
                <ItemContent>
                  <ItemTitle>{item.title}</ItemTitle>
                  <ItemDescription className="text-xs">
                    {item.description}
                  </ItemDescription>
                </ItemContent>
                <ItemActions>
                  <ChevronRight className="size-4 text-muted-foreground" />
                </ItemActions>
              </Item>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
