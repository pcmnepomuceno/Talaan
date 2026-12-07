// The three exported strings below are the cross-stack contract anchors: the header is the ImportRow
// fields (app/imports/schemas.py) and the lists are the ApplicationStatus and ModeOfWork values.
// tests/import-prompt.test.ts and tests/imports/test_prompt_contract.py keep them equal; keep each on
// one line in this exact form. The prompt below no longer embeds them: it asks for a plain table.
export const IMPORT_HEADER = "company,job_name,status,mode_of_work,job_url,date_applied,remarks";
export const IMPORT_STATUS_LIST = "saved,applied,screening,interviewing,offered,accepted,rejected,withdrawn,ghosted";
export const IMPORT_MODE_LIST = "on_site,hybrid,remote";

// The prompt the user copies into their AI chat.
export const IMPORT_PROMPT =
  "Make a table of my job applications, one row per application, with columns: company, job title, status, date applied, link, notes. Write date applied as YYYY-MM-DD. Use my emails or this chat, and leave a cell empty when you don't know. Reply with just the table, or a new Google Sheet if you can.";
