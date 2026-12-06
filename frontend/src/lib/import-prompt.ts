// The prompt the user copies into their AI chat. The three exported strings below are the contract
// with the API: the header is the ImportRow fields (app/imports/schemas.py) and the lists are the
// ApplicationStatus and ModeOfWork values. tests/import-prompt.test.ts and
// tests/imports/test_prompt_contract.py keep them equal; keep each on one line in this exact form.
export const IMPORT_HEADER = "company,job_name,status,mode_of_work,job_url,date_applied,remarks";
export const IMPORT_STATUS_LIST = "saved,applied,screening,interviewing,offered,accepted,rejected,withdrawn,ghosted";
export const IMPORT_MODE_LIST = "on_site,hybrid,remote";

export const IMPORT_PROMPT = [
  "Turn the job applications we discussed into a CSV I can paste into Talaan.",
  "",
  "Rules:",
  "- Reply with the CSV only, in one code block. No other text.",
  "- The first line is exactly this header:",
  IMPORT_HEADER,
  "- One row per job. Put a field in double quotes if it contains a comma, and write a quote inside it as two quotes.",
  `- status is one of: ${IMPORT_STATUS_LIST}`,
  `- mode_of_work is one of: ${IMPORT_MODE_LIST}`,
  "- date_applied is YYYY-MM-DD. Leave it empty only when status is saved.",
  "- job_url is the full link to the posting (http or https), or empty.",
  '- Put the platform in remarks, for example "Source: LinkedIn", plus any short note.',
  "- Use only what I told you. Leave a field empty rather than guessing.",
].join("\n");
