"use client";

import { Check } from "lucide-react";
import { useAppearance } from "@/components/settings/appearance-provider";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field";
import { Separator } from "@/components/ui/separator";
import { Toggle } from "@/components/ui/toggle";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { type PrimaryColor, primaryColors } from "@/lib/appearance";

export function AppearanceSettings() {
  const { primaryColor, saving, saved, error, chooseColor, toggleRainbow } =
    useAppearance();
  const rainbow = primaryColor === "rainbow";

  return (
    <Card className="max-w-2xl">
      <CardHeader>
        <CardTitle>
          <h2>Appearance</h2>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <FieldGroup>
          <FieldSet disabled={saving}>
            <FieldLegend id="primary-color-label">Primary color</FieldLegend>
            <FieldDescription id="primary-color-description">
              Pick the color for buttons, highlights, and focus rings.
            </FieldDescription>
            <ToggleGroup
              aria-labelledby="primary-color-label"
              aria-describedby="primary-color-description"
              variant="outline"
              size="lg"
              className="grid w-full grid-cols-2 @xl/card:grid-cols-4"
              value={rainbow ? [] : [primaryColor]}
              onValueChange={(values) => {
                const color = values[0] as PrimaryColor | undefined;
                if (color) void chooseColor(color);
              }}
            >
              {Object.entries(primaryColors).map(([color, label]) => (
                <ToggleGroupItem
                  key={color}
                  value={color}
                  aria-label={label}
                  disabled={saving}
                  className="min-h-11 justify-start"
                >
                  <span
                    data-primary-color={color}
                    aria-hidden="true"
                    className="size-4 shrink-0 rounded-full border border-current/40 bg-primary"
                  />
                  <span className="flex-1 text-left">{label}</span>
                  <span
                    data-icon="inline-end"
                    className="flex size-4 shrink-0"
                    aria-hidden="true"
                  >
                    {primaryColor === color ? (
                      <Check data-icon="inline-end" />
                    ) : null}
                  </span>
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </FieldSet>
          <Separator />
          <Field orientation="horizontal" data-disabled={saving}>
            <FieldContent>
              <FieldLabel htmlFor="rainbow-mode">Rainbow mode</FieldLabel>
              <FieldDescription id="rainbow-mode-description">
                Slowly drift through the colors.
                <span className="hidden motion-reduce:inline">
                  {" "}
                  Animation pauses while reduced motion is on.
                </span>
              </FieldDescription>
            </FieldContent>
            <Toggle
              id="rainbow-mode"
              aria-label="Rainbow mode"
              aria-describedby="rainbow-mode-description"
              variant="outline"
              className="min-h-11 min-w-20 shrink-0"
              pressed={rainbow}
              disabled={saving}
              onPressedChange={(pressed) => void toggleRainbow(pressed)}
            >
              <span
                aria-hidden="true"
                className="rainbow-swatch size-4 shrink-0 rounded-full border border-current/40"
              />
              {rainbow ? "On" : "Off"}
            </Toggle>
          </Field>
        </FieldGroup>
      </CardContent>
      <CardFooter>
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : (
          <output className="text-sm text-muted-foreground">
            {saving
              ? "Saving…"
              : saved
                ? "Saved to your account."
                : "Saved to your account automatically. Applies on all your devices."}
          </output>
        )}
      </CardFooter>
    </Card>
  );
}
