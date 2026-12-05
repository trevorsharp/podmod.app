import { useEffect } from "react";
import { get, useFormContext } from "react-hook-form";
import { ExclamationCircleIcon } from "@heroicons/react/20/solid";
import clsx from "clsx";
import type { FieldValues, PathValue } from "react-hook-form";
import type { FieldKey } from "@ui/types/FieldKey";

type InputProps<T extends FieldValues> = {
  formType: T | undefined;
  id: FieldKey<T>;
  placeholder?: string;
  prefix?: string;
  suffix?: string;
};

const Input = <T extends FieldValues>({ id, placeholder = "", prefix, suffix }: InputProps<T>) => {
  const {
    register,
    formState: { errors },
    watch,
    setValue,
  } = useFormContext<T>();

  const { message: errorMessage } = (get(errors, id) as { message: string }) ?? {};

  const value = watch(id);
  const field = register(id);
  const disableAutocorrect =
    prefix === "https://" || id.endsWith(".regex") || id.endsWith(".regexFlags");

  useEffect(() => {
    if (typeof value === "string" && prefix === "https://") {
      const normalized = value.trim().replace(/^https?:\/\//i, "");
      if (normalized === value) return;
      setValue<FieldKey<T>>(id, normalized as PathValue<T, FieldKey<T>>, {
        shouldValidate: normalized.length > 0 || !!errorMessage,
      });
    }
  }, [value, prefix, id, setValue, errorMessage]);

  return (
    <div className="flex flex-col">
      <div className="flex rounded-md">
        {prefix && (
          <span className="inline-flex items-center rounded-l-md border border-r-0 border-neutral-400 bg-neutral-100 px-3 text-neutral-600 md:text-sm dark:border-neutral-500 dark:bg-neutral-800 dark:text-neutral-300">
            {prefix}
          </span>
        )}

        <div className="relative grow">
          <input
            className={clsx(
              "w-full rounded-none border-0 bg-neutral-100 py-1.5 ring-1 ring-inset focus:ring-2 focus:ring-inset md:text-sm md:leading-6 dark:bg-neutral-800",
              errorMessage
                ? "text-red-900 ring-red-300 placeholder:text-red-400 focus:ring-red-500 dark:text-red-300"
                : "focus:ring-podmod ring-neutral-400 placeholder:text-neutral-500 dark:ring-neutral-500 dark:placeholder:text-neutral-400",
              !prefix && "rounded-l-md",
              !suffix && "rounded-r-md",
            )}
            id={id}
            type="text"
            spellCheck="false"
            autoCorrect={disableAutocorrect ? "off" : undefined}
            autoCapitalize={disableAutocorrect ? "none" : undefined}
            placeholder={placeholder}
            aria-label={placeholder || id}
            aria-invalid={!!errorMessage}
            aria-describedby={errorMessage ? `${id}-error` : undefined}
            {...field}
            onChange={(event) => {
              if (prefix === "https://") {
                event.target.value = event.target.value.trim().replace(/^https?:\/\//i, "");
              }
              void field.onChange(event);
            }}
          />

          {errorMessage && (
            <div className="pointer-events-none absolute inset-y-2 right-0 pr-3">
              <ExclamationCircleIcon className="h-5 w-5 text-red-500" />
            </div>
          )}
        </div>

        {suffix && (
          <span className="inline-flex items-center rounded-r-md border border-l-0 border-neutral-400 bg-neutral-100 px-3 text-neutral-600 md:text-sm dark:border-neutral-500 dark:bg-neutral-800 dark:text-neutral-300">
            {suffix}
          </span>
        )}
      </div>

      {errorMessage && (
        <p id={`${id}-error`} className="mt-2 text-sm text-red-600 dark:text-red-400">
          {errorMessage}
        </p>
      )}
    </div>
  );
};

export default Input;
