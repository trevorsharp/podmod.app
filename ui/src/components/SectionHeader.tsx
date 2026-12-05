import type { ReactNode } from "react";

type SectionTitleProps = {
  title: string;
  button?: ReactNode;
};

const SectionTitle = ({ title, button }: SectionTitleProps) => (
  <div className="flex items-end justify-between gap-12">
    <h3 className="text-lg leading-none font-semibold">{title}</h3>
    {button}
  </div>
);

export default SectionTitle;
