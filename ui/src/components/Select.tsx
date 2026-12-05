import { useFormContext } from "react-hook-form";
import type { FieldValues } from "react-hook-form";
import type { FieldKey } from "@ui/types/FieldKey";

type SelectProps<T extends FieldValues, TValue extends string> = {
  formType: T | undefined;
  id: FieldKey<T>;
  label?: string;
  options: Readonly<{ value: TValue; label: string }[]>;
  onValueChange?: (value: TValue) => void;
};

const Select = <T extends FieldValues, TValue extends string>({
  id,
  options,
  label = "Duration units",
  onValueChange,
}: SelectProps<T, TValue>) => {
  const { register } = useFormContext<T>();
  const field = register(id);

  return (
    <div className="max-w-full shrink-0">
      <select
        className="focus:ring-podmod block w-full min-w-max rounded-md border-0 bg-neutral-100 py-1.5 pr-10 pl-3 ring-1 ring-neutral-400 ring-inset focus:ring-2 md:text-sm md:leading-6 dark:bg-neutral-800 dark:ring-neutral-500"
        id={id}
        aria-label={label}
        {...field}
        onChange={(event) => {
          void field.onChange(event);
          onValueChange?.(event.target.value as TValue);
        }}
      >
        {options.map(({ value, label: optionLabel }) => (
          <option key={value} value={value}>
            {optionLabel}
          </option>
        ))}
      </select>
    </div>
  );
};

export default Select;
