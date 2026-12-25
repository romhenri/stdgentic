/** Shown on a run reopened from history when it used files history leaves out. */
export function MissingFilesNote({ files }: { files: string[] }) {
  if (files.length === 0) return null;
  return (
    <p className="text-sm text-amber-600">
      This run used {files.join(" and ")}, which history does not keep. The
      saved results are below. To run again, attach{" "}
      {files.length === 1 ? "the file" : "the files"} first.
    </p>
  );
}
