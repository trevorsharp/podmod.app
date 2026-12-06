import { useFieldArray, useFormContext } from "react-hook-form";
import z from "zod";
import AddButton from "@ui/components/AddButton";
import DeleteButton from "@ui/components/DeleteButton";
import Input from "@ui/components/Input";
import SectionHeader from "@ui/components/SectionHeader";
import { source } from "@shared/schemas/sources";
import { MAX_SOURCES_PER_FEED } from "@shared/schemas/modConfig";
import formSection from "@ui/utils/formSection";

const section = formSection({
  key: "sources",
  schema: z
    .array(z.object({ url: source }))
    .refine(
      (values) => values.some((value) => value.url !== undefined),
      "Must contain at least one source",
    ),
  defaultValue: [{ url: "" }],
  Component: ({ formType }) => {
    const { control } = useFormContext();

    const { fields, append, remove } = useFieldArray<NonNullable<typeof formType>>({
      control: control,
      name: "sources",
    });

    return (
      <div className="flex flex-col gap-4">
        <SectionHeader
          title="Sources"
          button={
            <AddButton
              disabled={fields.length >= MAX_SOURCES_PER_FEED}
              onClick={() => append({ url: "" }, { shouldFocus: false })}
            />
          }
        />

        <div className="flex flex-col gap-2">
          {fields.map((field, index) => (
            <div className="flex items-start gap-3" key={field.id}>
              <Input
                formType={formType}
                id={`sources.${index}.url`}
                placeholder="Source URL"
                prefix="https://"
              />
              {fields.length > 1 && <DeleteButton onClick={() => remove(index)} />}
            </div>
          ))}
        </div>
      </div>
    );
  },
});

export default section;
