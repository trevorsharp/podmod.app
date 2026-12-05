const decodeEntities = (text: string) => {
  const textarea = document.createElement("textarea");
  textarea.innerHTML = text.replaceAll("<", "&lt;");
  return textarea.value;
};

export default decodeEntities;
