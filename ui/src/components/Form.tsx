import { useEffect } from "react";
import { FormProvider, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import z from "zod";
import imageUrl from "@ui/formSections/imageUrl";
import mods from "@ui/formSections/mods";
import sources from "@ui/formSections/sources";
import title from "@ui/formSections/title";
import modConfigSchema from "@shared/schemas/modConfig";
import urlSchema from "@shared/schemas/url";
import sourcesSchema from "@shared/schemas/sources";
import type { ModConfig } from "@shared/types/ModConfig";

export type SourceError = {
  sources: string[];
  url?: string;
  message: string;
};

export type SourceInputState = "empty" | "valid" | "invalid";

type FormProps = {
  modConfig: ModConfig | undefined;
  setModConfig: (_: ModConfig) => void;
  onValidityChange: (valid: boolean) => void;
  sourceError?: SourceError;
  onSourceStateChange: (state: SourceInputState) => void;
  onSourceRetry: () => void;
};

const Form = ({
  modConfig,
  setModConfig,
  onValidityChange,
  sourceError,
  onSourceStateChange,
  onSourceRetry,
}: FormProps) => {
  const form = useForm({
    mode: "onChange",
    resolver: zodResolver(
      z
        .object({ version: z.string() })
        .and(sources.schema)
        .and(title.schema)
        .and(imageUrl.schema)
        .and(mods.schema),
    ),
    defaultValues: {
      version: "v1",
      ...sources.defaultValue,
      ...title.defaultValue,
      ...imageUrl.defaultValue,
      ...mods.defaultValue,
      ...modConfig,
      title: modConfig?.title ?? "",
      imageUrl: modConfig?.imageUrl ?? "",
      mods: modConfig?.mods?.length ? modConfig.mods : mods.defaultValue.mods,
      sources: modConfig?.sources.map((url) => ({ url })) ?? sources.defaultValue.sources,
    },
  });

  const validateAndUpdateModConfig = (formValues: unknown) => {
    const sourceValues = sources.schema.safeParse(formValues);
    if (!sourceValues.success) {
      onValidityChange(false);
      return;
    }
    const result = modConfigSchema.safeParse({
      ...(formValues as object),
      sources: sourceValues.data.sources.map((source) => source.url),
    });
    onValidityChange(result.success);
    if (result.success) setModConfig(result.data);
  };

  const retrySources = () => {
    if (!sourceError) return;
    const result = sourcesSchema.safeParse(form.getValues("sources")?.map((source) => source.url));
    if (result.success && JSON.stringify(result.data) === JSON.stringify(sourceError.sources)) {
      onSourceRetry();
    }
  };

  const onSubmit = form.handleSubmit((values) => {
    validateAndUpdateModConfig(values);
    retrySources();
  });

  const currentFormValues = useWatch({ control: form.control });
  const serializedValues = JSON.stringify(currentFormValues);
  const serializedSources = JSON.stringify(currentFormValues.sources);

  useEffect(() => {
    const values = form.getValues("sources")?.map((source) => source.url) ?? [];
    const hasSource = values.some((value) => typeof value === "string" && value.trim() !== "");
    onSourceStateChange(
      !hasSource ? "empty" : sourcesSchema.safeParse(values).success ? "valid" : "invalid",
    );
  }, [serializedSources, onSourceStateChange]);

  useEffect(() => {
    form.getValues("sources")?.forEach((_, index) => {
      const name = `sources.${index}.url` as const;
      if (form.getFieldState(name).error?.type === "server") form.clearErrors(name);
    });
    if (!sourceError) return;
    const result = sourcesSchema.safeParse(form.getValues("sources")?.map((source) => source.url));
    if (!result.success || JSON.stringify(result.data) !== JSON.stringify(sourceError.sources))
      return;
    let assigned = false;
    form.getValues("sources")?.forEach((value, index) => {
      const result = urlSchema.safeParse(value.url);
      if (!result.success) return;
      if (sourceError.url ? result.data === sourceError.url : !assigned) {
        form.setError(`sources.${index}.url`, { type: "server", message: sourceError.message });
        assigned = true;
      }
    });
  }, [sourceError, serializedSources]);

  useEffect(() => {
    onValidityChange(false);
    const timeout = setTimeout(() => validateAndUpdateModConfig(JSON.parse(serializedValues)), 350);
    return () => clearTimeout(timeout);
  }, [serializedValues]);

  return (
    <FormProvider {...form}>
      <form
        className="flex max-w-5xl flex-col items-center justify-center gap-8"
        onSubmit={onSubmit}
      >
        <div
          className="w-full"
          onBlur={(event) => {
            if (event.target instanceof HTMLInputElement) retrySources();
          }}
        >
          <sources.Component />
        </div>

        <div className="flex flex-col justify-between gap-8 md:flex-row md:gap-10">
          <title.Component />
          <imageUrl.Component />
        </div>

        <mods.Component />
        <button className="hidden" type="submit" />
      </form>
    </FormProvider>
  );
};

export default Form;
