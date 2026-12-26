import type { ComponentProps } from "react";
import { Field, FieldError, FieldLabel } from "@/components/ui/field.tsx";
import { Input } from "@/components/ui/input.tsx";

type TextFieldProps = ComponentProps<typeof Input> & { label: string; error?: string };

export default function TextField({ label, error, id, name, ...props }: TextFieldProps) {
  const fieldId = id ?? name;
  return (
    <Field data-invalid={!!error}>
      <FieldLabel htmlFor={fieldId}>{label}</FieldLabel>
      <Input id={fieldId} name={name} aria-invalid={!!error} {...props} />
      {error ? <FieldError>{error}</FieldError> : null}
    </Field>
  );
}
