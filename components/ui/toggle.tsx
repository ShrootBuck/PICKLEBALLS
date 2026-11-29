"use client";

import { Toggle as TogglePrimitive } from "@base-ui/react/toggle";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const toggleVariants = cva(
  "group/toggle data-[tone=success]:aria-pressed:border-success/60 data-[tone=success]:aria-pressed:bg-success/12 data-[tone=success]:aria-pressed:text-success data-[tone=success]:aria-pressed:hover:bg-success/16 data-[tone=success]:aria-pressed:hover:text-success data-[tone=destructive]:aria-pressed:border-destructive/60 data-[tone=destructive]:aria-pressed:bg-destructive/12 data-[tone=destructive]:aria-pressed:text-destructive data-[tone=destructive]:aria-pressed:hover:bg-destructive/16 data-[tone=destructive]:aria-pressed:hover:text-destructive inline-flex items-center justify-center gap-1.5 rounded-lg text-sm font-medium whitespace-nowrap pressable outline-none hover:bg-muted hover:text-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 aria-pressed:border-primary/60 aria-pressed:bg-primary/12 aria-pressed:text-primary aria-pressed:hover:bg-primary/16 aria-pressed:hover:text-primary dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: "bg-transparent",
        outline: "border border-input bg-transparent hover:bg-muted",
      },
      size: {
        default:
          "h-10 min-w-10 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
        sm: "h-7 min-w-7 rounded-[min(var(--radius-md),12px)] px-2.5 text-[0.8rem] has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-9 min-w-9 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

function Toggle({
  className,
  variant = "default",
  size = "default",
  ...props
}: TogglePrimitive.Props & VariantProps<typeof toggleVariants>) {
  return (
    <TogglePrimitive
      data-slot="toggle"
      className={cn(toggleVariants({ variant, size, className }))}
      {...props}
    />
  );
}

export { Toggle, toggleVariants };
