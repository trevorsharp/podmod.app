import { useController, useFormContext } from "react-hook-form";
import clsx from "clsx";

const days = [
  ["mon", "Monday"],
  ["tue", "Tuesday"],
  ["wed", "Wednesday"],
  ["thu", "Thursday"],
  ["fri", "Friday"],
  ["sat", "Saturday"],
  ["sun", "Sunday"],
] as const;

const WeekdayFilter = ({ index }: { index: number }) => {
  const { register, watch, control } = useFormContext();
  const { field: daysField, fieldState } = useController({
    control,
    name: `mods.${index}.days`,
    defaultValue: [],
  });
  const selectedDays = (daysField.value ?? []) as string[];
  const timeZone = watch(`mods.${index}.timeZone`) as string;
  const timeZones = Array.from(new Set([timeZone, "UTC", ...Intl.supportedValuesOf("timeZone")]))
    .filter(Boolean)
    .sort();
  const error = fieldState.error?.message;
  const errorId = `mods.${index}.days-error`;

  return (
    <div className="flex min-w-0 flex-col gap-3 lg:flex-row lg:items-start">
      <fieldset
        className="min-w-0 lg:w-fit lg:shrink-0"
        aria-label="Publication days"
        aria-describedby={error ? errorId : undefined}
      >
        <div className="flex flex-wrap gap-2">
          {days.map(([value, label]) => {
            const selected = selectedDays.includes(value);
            return (
              <button
                key={value}
                ref={value === "mon" ? daysField.ref : undefined}
                type="button"
                aria-label={label}
                aria-pressed={selected}
                aria-invalid={!!error}
                onBlur={daysField.onBlur}
                onClick={() =>
                  daysField.onChange(
                    selected
                      ? selectedDays.filter((day) => day !== value)
                      : days
                          .filter(([day]) => selectedDays.includes(day) || day === value)
                          .map(([day]) => day),
                  )
                }
                className={clsx(
                  "focus-visible:outline-podmod h-9 w-14 cursor-pointer rounded-md border px-2 text-sm font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2",
                  selected
                    ? "border-podmod bg-podmod dark:text-podmod-ink text-white"
                    : "text-podmod-ink border-neutral-400 bg-neutral-100 hover:bg-neutral-200 dark:border-neutral-500 dark:bg-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-700",
                )}
              >
                {label.slice(0, 3)}
              </button>
            );
          })}
        </div>
        {error && (
          <p id={errorId} role="alert" className="mt-2 text-sm text-red-600 dark:text-red-400">
            {error}
          </p>
        )}
      </fieldset>
      <label className="flex min-w-0 flex-col gap-1 text-sm lg:!w-auto lg:flex-1 lg:flex-row lg:items-center lg:gap-2">
        <select
          aria-label="Time Zone"
          className="focus:ring-podmod block w-full min-w-0 rounded-md border-0 bg-neutral-100 py-1.5 pr-10 pl-3 text-base ring-1 ring-neutral-400 ring-inset focus:ring-2 md:text-sm md:leading-6 dark:bg-neutral-800 dark:ring-neutral-500"
          {...register(`mods.${index}.timeZone`)}
        >
          {timeZones.map((zone) => (
            <option key={zone} value={zone}>
              {zone.replaceAll("_", " ")}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
};

export default WeekdayFilter;
