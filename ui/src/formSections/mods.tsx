import { useFieldArray, useFormContext } from "react-hook-form";
import z from "zod";
import AddButton from "@ui/components/AddButton";
import DeleteButton from "@ui/components/DeleteButton";
import Input from "@ui/components/Input";
import MoveUpButton from "@ui/components/MoveUpButton";
import SectionHeader from "@ui/components/SectionHeader";
import Select from "@ui/components/Select";
import WeekdayFilter from "@ui/components/WeekdayFilter";
import mod from "@shared/schemas/mod";
import formSection from "@ui/utils/formSection";

const modTypeOptions = [
  { value: "includes-text", label: "Includes Text" },
  { value: "excludes-text", label: "Excludes Text" },
  { value: "replace-text", label: "Replace Text" },
  { value: "remove-text", label: "Remove Text" },
  { value: "prepend-text", label: "Prepend Text" },
  { value: "append-text", label: "Append Text" },
  { value: "matches-regex", label: "Matches Regex" },
  { value: "replace-regex", label: "Replace Regex" },
  { value: "remove-regex", label: "Remove Regex" },
  { value: "minimum-duration", label: "Minimum Duration" },
  { value: "maximum-duration", label: "Maximum Duration" },
  { value: "day-of-week", label: "Day of the Week" },
] as const;

const durationOptions = [
  { value: "hours", label: "Hours" },
  { value: "minutes", label: "Minutes" },
  { value: "seconds", label: "Seconds" },
] as const;

const defaultMod = { type: "includes-text", text: "" } as const;

const section = formSection({
  key: "mods",
  schema: z.array(mod),
  defaultValue: [defaultMod],
  Component: ({ formType }) => {
    const { control, watch } = useFormContext<NonNullable<typeof formType>>();

    const { fields, append, remove, swap, update } = useFieldArray<NonNullable<typeof formType>>({
      control: control,
      name: "mods",
    });

    return (
      <div className="flex flex-col gap-4">
        <SectionHeader
          title="Episode Mods"
          button={<AddButton onClick={() => append(defaultMod, { shouldFocus: false })} />}
        />

        <div className="flex flex-col items-center gap-6 md:gap-3">
          {fields.map((field, index) => {
            const modType = watch(`mods.${index}.type`) ?? "";

            return (
              <div
                className="flex flex-wrap items-start justify-between gap-3 rounded-xl bg-neutral-100 p-5 md:flex-nowrap md:bg-transparent md:p-0 dark:bg-neutral-800 dark:md:bg-transparent"
                key={field.id}
              >
                <Select
                  formType={formType}
                  id={`mods.${index}.type`}
                  label="Modification type"
                  options={modTypeOptions}
                  onValueChange={(type) => {
                    const defaults = {
                      text: "",
                      replace: "",
                      regex: "",
                      regexFlags: "",
                      duration: 0,
                      units: "minutes" as const,
                      days: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const,
                      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
                    };
                    update(index, {
                      ...defaults,
                      days: [...defaults.days],
                      ...watch(`mods.${index}`),
                      type,
                    });
                  }}
                />

                {fields.length > 1 && (
                  <div className="flex max-w-fit gap-2 md:order-last">
                    {index > 0 && <MoveUpButton onClick={() => swap(index, index - 1)} />}
                    <DeleteButton onClick={() => remove(index)} />
                  </div>
                )}

                {modType === "day-of-week" && <WeekdayFilter index={index} />}

                {modType.endsWith("-text") && (
                  <Input formType={formType} id={`mods.${index}.text`} placeholder="Text" />
                )}

                {modType.endsWith("-regex") && (
                  <>
                    <Input
                      formType={formType}
                      id={`mods.${index}.regex`}
                      placeholder="Regex"
                      prefix="/"
                      suffix="/"
                    />
                    <div className="w-full md:w-[30rem]">
                      <Input
                        formType={formType}
                        id={`mods.${index}.regexFlags`}
                        placeholder="Regex Flags"
                      />
                    </div>
                  </>
                )}

                {modType.startsWith("replace-") && (
                  <Input
                    formType={formType}
                    id={`mods.${index}.replace`}
                    placeholder="Replacement Text"
                  />
                )}

                {modType.endsWith("-duration") && (
                  <div className="flex gap-3">
                    <Input
                      formType={formType}
                      id={`mods.${index}.duration`}
                      placeholder="Duration"
                    />
                    <Select
                      formType={formType}
                      id={`mods.${index}.units`}
                      options={durationOptions}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  },
});

export default section;
