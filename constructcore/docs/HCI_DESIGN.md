# ConstructCore: HCI design notes

How the interface applies Human-Computer Interaction principles. Each row says where to see it in the app.

## Nielsen's 10 usability heuristics
| Heuristic | How it is applied | Where |
|---|---|---|
| 1 Visibility of system status | Loading skeletons, progress bars with percentages, toast messages after every action, active menu item highlighted, breadcrumbs | Dashboard, all forms, sidebar |
| 2 Match with the real world | Construction words (WBS, tasks, site, variation order), PKR amounts, dates like "31 Oct 2026" | Project pages |
| 3 User control and freedom | Cancel on every form and dialog, Esc closes dialogs, breadcrumbs, remove dependency, archive instead of delete | Modals, Project page |
| 4 Consistency and standards | One button style per meaning (orange = main action, white = secondary, red = destructive), same place for the main action (top right), same form layout | Whole app |
| 5 Error prevention | Date pickers limited to the project dates, finish date cannot precede start, Sign in disabled until both fields are filled, confirmation before archive or deactivate, circular dependencies refused | Forms |
| 6 Recognition rather than recall | Icons with labels, search boxes with example text, status filter chips, demo account chips on login, hints under fields | Menu, lists, login |
| 7 Flexibility and efficiency | Search and filter on lists, keyboard friendly (Tab, Enter, Esc), sticky Create button on the long form, quick "New project" button on dashboard | Lists, forms |
| 8 Aesthetic and minimalist design | Cards, white space, tabs (Overview, Schedule, Tasks, Dependencies) instead of one long page, forms grouped in 4 numbered sections | Project page, New project |
| 9 Help users recognise and recover from errors | Plain-language messages next to the field with what to do, an error summary at the top, focus moves to the first error | New project, login |
| 10 Help and documentation | Hint text under fields, empty states that explain the next step | Forms, empty lists |

## Other principles
- **Shneiderman: closure** - a message confirms the end of each task ("Project PRJ-2026-003 was created. Next, add its team and tasks.").
- **Hick's law** - the menu is grouped (Workspace, Modules, Administration) and shows only what the role may use; long forms are split into sections.
- **Fitts's law** - large buttons (minimum 42 px high, 44 px on inputs), the main action is large and in a consistent corner.
- **Gestalt (proximity, similarity)** - related fields sit in one card; same type of information has the same look.
- **Accessibility (WCAG 2.1 AA)** - text contrast of at least 4.5:1, visible keyboard focus, every field has a label linked to it, error text is announced to screen readers, colour is never the only signal (badges also have words), skip-to-content link, reduced-motion support. An automatic axe-core check on 8 screens found 0 violations (this does not replace a test with real users).
- **Responsive design** - a Site Supervisor works on a phone, so the menu becomes a slide-in drawer and tables scroll sideways under 960 px.

## Colour and brand
| Use | Colour |
|---|---|
| Sidebar, headings (trust, calm) | Deep teal slate #0F2A33 |
| Main action, progress, logo (action, construction) | Safety orange #F97316 (text on orange is dark for contrast) |
| Links, focus ring | Teal #0E7490 |
| Success, warning, danger | Green #15803D, amber #92400E, red #B91C1C |
| Page background | Warm concrete #F4F5F2 |

The logo is an isometric block (the "core" of a building) in three orange tones with the wordmark ConstructCore. Files are in the `brand` folder.

## How to evaluate it with users (for the report)
Test with 5 to 8 people on tasks such as: sign in, create a project, add a task for a supervisor, find the overdue tasks. Measure task success, time on task and errors, and give the System Usability Scale (SUS) questionnaire.

## Version 4 additions
- **Home link:** the logo (top left) always returns to the home page of the role in use.
- **Visibility of status:** a notification bell with an unread count, a "Using role" label after a switch, and a count badge on Approvals.
- **Error prevention:** Delete is confirmed and explained, and is refused with a clear reason when the person still manages projects or tasks.
- **Recovery:** every form shows what to fix next to the field (for example the CNIC and mobile formats).
