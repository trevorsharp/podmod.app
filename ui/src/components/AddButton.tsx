import { PlusIcon } from "@heroicons/react/20/solid";
import type { MouseEventHandler } from "react";

type ButtonProps = {
  onClick?: MouseEventHandler<HTMLButtonElement> | undefined;
  disabled?: boolean;
};

const AddButton = ({ onClick, disabled }: ButtonProps) => (
  <button
    className="bg-podmod hover:bg-podmod-dark focus-visible:outline-podmod inline-flex items-center rounded-md px-1 py-1 text-sm font-semibold text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
    type="button"
    aria-label="Add row"
    onClick={onClick}
    disabled={disabled}
  >
    <PlusIcon className="h-5 w-5" aria-hidden="true" />
  </button>
);

export default AddButton;
