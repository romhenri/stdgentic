import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LANGUAGES } from "@/lib/languages";

/** Suggests the main languages and takes any other. */
export function LanguageField({
  value,
  onChange,
  label = "Output language",
  placeholder = "Same as the input",
  required = false,
}: {
  value: string;
  onChange: (next: string) => void;
  label?: string;
  placeholder?: string;
  required?: boolean;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor="language">
        {label}
        {required && <span className="text-muted-foreground"> *</span>}
      </Label>
      {/* Before the input, so the input stays last and gets no bottom margin. */}
      <datalist id="languages">
        {LANGUAGES.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      <Input
        id="language"
        list="languages"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        required={required}
        placeholder={placeholder}
        className="w-56"
      />
    </div>
  );
}
