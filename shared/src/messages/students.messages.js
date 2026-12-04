// students messages, part 1: list, registration with drafts, profile and documents.
// Where a text comes from: "Figma" = the words of a frame, "approved" = approved by the developer on
// 2026-12-03 (spec, db.md "Message texts", STU-Q-002, STU-Q-005), everything else was approved
// with the contract on 2026-12-04 (stage 4). {placeholders} are filled with formatMessage (./format.js): in `errors` by the API before it
// answers, elsewhere by the screen. Labels and helper texts that Figma draws stay in the screens. The
// fields of a guardian: ./parentFields.messages.js.

export const studentMessages = {
  // ---------- fields (schemas in ../schemas/students.schema.js) ----------
  fullName: {
    required: 'Enter the student’s full name', // Figma AD-STU-02 / Field errors
    max: 'Full name must be at most 100 characters',
    invalid: 'Full name contains characters that can’t be used in a name', // STU-BR-91
  },
  dateOfBirth: {
    required: 'Enter the date of birth',
    invalid: 'Enter a real date, for example 14 Mar 2014', // V-STU-03; example from Figma
    past: 'Date of birth must be in the past', // Figma AD-STU-02 / Field errors
  },
  gender: { required: 'Choose a gender' },
  bloodGroup: { invalid: 'Choose a blood group from the list' },
  nationality: { required: 'Choose a nationality' },
  motherTongue: { invalid: 'Choose a mother tongue from the list' },
  previousSchool: { max: 'Previous school must be at most 150 characters' },
  grade: { required: 'Choose a grade' },
  section: { required: 'Choose a section' },
  guardians: {
    required: 'Add at least one guardian',
    max: 'A registration can have at most 20 guardians',
    sameMobile: 'Another guardian of this student already has this mobile number',
    sameParent: 'This parent is already a guardian of this student',
    mobileNeeded: '{parentName} needs a mobile number to be the primary contact', // STU-BR-65, approved
    parentGone: 'This parent was not found. Choose another parent or fill in the details',
  },
  documentType: { required: 'Choose a document type' },
  reportCardYear: {
    required: 'Choose the session of the report card',
    range: 'The session of a report card must start between 1990 and 2100', // STU-BR-92
  },
  file: {
    required: 'Choose a file',
    empty: 'This file is empty. Choose another file',
    tooLarge: 'This file is larger than 5 MB. Choose a smaller one', // STU-BR-50
    type: 'Choose a PDF, JPG or PNG file', // STU-BR-50
    photoType: 'Choose a JPG or PNG file', // STU-BR-50
    nameTooLong: 'The file name must be at most 255 characters. Rename the file and try again',
  },
  originalsVerified: { invalid: 'Original documents verified must be ticked or not ticked' },
  search: { max: 'Search with at most 100 characters' },
  parentSearch: { min: 'Type at least 3 characters' },
  version: { invalid: 'Reload the page and try again' },

  // ---------- API errors: 409 CONFLICT with details.reason, or 404 NOT_FOUND where noted ----------
  errors: {
    // record_changed, approved (the two about a file in stage 4). …Unknown: the account was deleted
    draftSaveChanged:
      '{name} changed this draft on {dateTime}, so your changes were not saved. They are still on this page. Open the draft in a new tab to see the latest version, then make your changes there.',
    draftSaveChangedUnknown:
      'This draft was changed on {dateTime}, so your changes were not saved. They are still on this page. Open the draft in a new tab to see the latest version, then make your changes there.',
    draftRegisterChanged:
      '{name} changed this draft on {dateTime}, so the student was not registered. Open the draft again, check the details and choose Register.',
    draftRegisterChangedUnknown:
      'This draft was changed on {dateTime}, so the student was not registered. Open the draft again, check the details and choose Register.',
    draftDeleteChanged:
      '{name} changed this draft on {dateTime}, so it was not deleted. Open the draft and check it before you delete it.',
    draftDeleteChangedUnknown:
      'This draft was changed on {dateTime}, so it was not deleted. Open the draft and check it before you delete it.',
    draftFileChanged:
      '{name} changed this draft on {dateTime}, so the file was not removed. Open the draft again and check its documents.',
    draftFileChangedUnknown:
      'This draft was changed on {dateTime}, so the file was not removed. Open the draft again and check its documents.',
    // 404. The first is approved
    draftSaveGone:
      'This draft was registered or deleted, so your changes were not saved. They are still on this page. Check the student list before you register this student again.',
    draftGone: 'This draft was not found. It may have been registered or deleted.',
    studentNotFound: 'This student was not found',
    documentGone: 'This document was replaced or deleted. Check the list and try again.',
    // 409
    possibleDuplicate:
      '{studentName} may already be registered, so nothing was saved. Check the records, then register again if this is a different child.',
    sectionFull: '{className} is full, so the student was not registered. Choose another section.',
    chooseClassAgain:
      'The chosen class belongs to another academic session, so the student was not registered. Choose the class again.', // STU-BR-79
    noCurrentSession:
      'Your school has no current academic session, so students can’t be registered yet.',
    sessionNotOpen:
      'Students can be registered only into the current or the next academic session.', // STU-BR-16
    sessionOver:
      'The academic session {sessionName} ended on {date}, so no more students can be registered into it.', // STU-BR-88
    numbersUsedUp:
      'All 9,999 admission numbers of {year} are used, so the student was not registered.',
    tryAgain: 'Too many people are saving at the same moment. Nothing was saved. Try again.',
    uploadGone:
      'A file you uploaded is no longer available, so nothing was saved. Files that are not saved are deleted after 24 hours. Upload it again.', // STU-BR-71
    documentExists: 'This document was already uploaded. Check the list before you replace it.',
    studentLeft: '{studentName} left the school on {date}. The profile is read-only.', // STU-BR-45
  },

  // ---------- duplicate warning, AD-STU-02 (STU-BR-19) ----------
  duplicate: {
    title: '{studentName} may already be registered', // Figma
    draft:
      'A draft registration with the same name and date of birth ({dateOfBirth}) was saved on {date} by {name}. Open that draft, or continue if this is a different child.', // Figma
    draftUnknown:
      'A draft registration with the same name and date of birth ({dateOfBirth}) was saved on {date}. Open that draft, or continue if this is a different child.',
    student:
      'A student with the same name and date of birth ({dateOfBirth}) is already registered: {admissionNumber} · {className}. Open that student, or continue if this is a different child.', // approved
    left: 'A student with the same name and date of birth ({dateOfBirth}) left the school on {date}: {admissionNumber} · {className}. Open that student, or continue if this is a different child.',
    several:
      '{count} records have the same name and date of birth ({dateOfBirth}). Check them, or continue if this is a different child.',
    openDraft: 'Open draft',
    openStudent: 'Open student',
  },

  // ---------- list, AD-STU-01 ----------
  list: {
    subtitle: '{count} students from {firstGrade} to {lastGrade} · session {sessionName}', // Figma
    subtitleOneGrade: '{count} students in {firstGrade} · session {sessionName}',
    subtitleOne: '1 student · session {sessionName}',
    subtitleTeacher: '{count} students in {className} · session {sessionName}',
    subtitleTeacherOne: '1 student in {className} · session {sessionName}',
    emptyTitle: 'No students yet', // Figma
    emptyText: 'Register your first student.', // Figma, without the import until part 2
    emptyTextReadOnly: 'Students appear here once they are registered.',
    teacherNoClassTitle: 'You are not a class teacher in this session',
    teacherNoClassText: 'Once you are the class teacher of a section, its students appear here.',
    teacherEmptyTitle: 'No students in {className} yet',
    teacherEmptyText: 'Students appear here once they are placed in your class.',
    noMatch: 'No students match “{search}”',
    noMatchIn: 'No students match “{search}” in {filter}', // Figma
    noneIn: 'No students in {filter}',
    noMatchText:
      'Try another name or admission number, or clear the filters to see all {count} students.', // Figma
    loadFailedTitle: 'Couldn’t load students', // Figma
    loadFailedText: 'Check your connection and try again. Your search and filters are kept.', // Figma
    exportFailed: 'Couldn’t export the list. Check your connection and try again.',
    tableScrollLabel: 'Students, scroll sideways to see all columns',
  },

  // ---------- registration, AD-STU-02 to 07 ----------
  registration: {
    errorsTitle: '{count} fields need attention', // Figma
    errorsTitleOne: '1 field needs attention',
    errorsText: 'Check the marked fields to continue.',
    draftErrorsText: 'Check the marked fields to save the draft.',
    reviewErrorsText: 'Open the marked steps and complete them, then register the student.',
    failedTitle: '{studentName} was not registered',
    saveFailedTitle: 'The draft was not saved',
    loadFailedTitle: 'Couldn’t load this registration',
    loadFailedText: 'Check your connection and try again.',
    draftSaved: 'The draft of {studentName} was saved.',
    leaveTitle: 'Leave without saving?',
    leaveText: 'What you entered since the last save will be lost.',
    leaveStay: 'Stay on this page',
    leaveConfirm: 'Leave without saving',
    numberPending: 'Given when you register',
    guardianTitle: 'Guardian {n}',
    primaryContactHint: 'The school contacts this guardian first.', // approved (STU-Q-005)
    addAnotherGuardian: 'Add another guardian',
    removeGuardian: 'Remove guardian {n}',
    unlinkChosenParent: 'Fill in the details instead',
    chosenParentAddressHint: '{parentName} has no address yet. It will be saved for this parent.', // STU-BR-84
    classText:
      'Each section shows how many seats are taken. The class teacher comes with the section.',
    seats: 'Section {section} · {taken} of {capacity}', // Figma
    seatsFull: 'Section {section} · {taken} of {capacity} · full', // Figma
    seatsLeft: 'Section {section} has {count} seats left', // Figma
    seatsLeftOne: 'Section {section} has 1 seat left',
    classTeacher: 'Class teacher: {name}.', // Figma
    noSections: '{grade} has no sections in this session yet. Choose another grade.',
    allFull: 'Every section of {grade} is full. Choose another grade, or save a draft.',
    classOutdated: 'The class saved in this draft is no longer open. Choose the class again.', // STU-BR-79
    documentsText: 'PDF, JPG or PNG, up to 5 MB each. Missing documents can be added later.',
    birthCertificateHint: 'Can be added later',
    transferCertificateHint: 'For students who come from another school',
    uploadDropped:
      '{fileName} didn’t upload: the connection dropped at {percent}%. Choose the file again.', // Figma
    notAdded: 'Not added', // approved (STU-Q-005)
    successTitle: '{studentName} is registered', // Figma
    successText: 'Admission number {admissionNumber} · {className} · roll {rollNumber}.', // Figma
    missingTitle: '{count} documents still to collect', // Figma
    missingTitleOne: '1 document still to collect',
  },

  // ---------- find a parent, AD-STU-17 inside registration ----------
  linkParent: {
    title: 'Link a parent to {studentName}', // Figma
    text: 'Search parents already registered at {schoolShortName} by mobile number, name or email.', // Figma
    noMatch: 'No parent found for “{search}”', // Figma
    noMatchText:
      'Check the spelling or search by mobile number. If this parent is new to {schoolShortName}, close this window and fill in the details.',
    more: 'Only the first {count} are shown. Type more to find the right parent.',
    noChildren: 'no children enrolled', // Figma
    noMobile: 'no mobile number',
    failed: 'Couldn’t search parents. Check your connection and try again.',
  },

  // ---------- profile, AD-STU-11, 15, 16, 18 ----------
  profile: {
    notFoundTitle: 'This student was not found',
    notFoundText: 'Check the address, or look for the student in the list.',
    backToList: 'Back to students',
    loadFailedTitle: 'Couldn’t load this student',
    overviewFailedTitle: 'Couldn’t load {studentName}’s overview', // Figma, with the full name
    personalFailedTitle: 'Couldn’t load {studentName}’s personal details',
    guardiansFailedTitle: 'Couldn’t load {studentName}’s guardians',
    academicsFailedTitle: 'Couldn’t load {studentName}’s academic history',
    documentsFailedTitle: 'Couldn’t load {studentName}’s documents', // Figma, with the full name
    failedText: 'Check your connection and try again.',
    active: 'Active', // Figma
    newAdmission: 'New admission', // Figma AD-STU-23 / Empty
    leaving: 'Leaving {date}', // Figma AD-STU-13 / Success
    left: 'Left on {date}',
    moving: 'Moves to {className} on {date}', // Figma AD-STU-12 / Success
    lastUpdated: 'Last updated {date} by {name}', // Figma
    lastUpdatedUnknown: 'Last updated {date}',
    notAdded: 'Not added', // Figma
    guardiansLinked: '{count} guardians linked', // approved (STU-Q-005)
    guardiansLinkedOne: '1 guardian linked',
    sessionCurrent: 'Current', // Figma
    sessionUpcoming: 'Not started',
    sessionCompleted: 'Completed',
    sessionLeft: 'Left',
  },

  // ---------- documents, AD-STU-23 and 24 ----------
  documents: {
    verified: 'Verified', // Figma
    awaitingReview: 'Awaiting review', // Figma
    missing: 'Missing', // Figma
    missingOneTitle: '{document} is missing', // Figma
    missingManyTitle: '{count} documents are missing',
    missingText: 'Use Upload file in the list below.',
    missingTextReadOnly: 'The admissions office can add it.',
    emptyTitle: 'No documents yet', // Figma
    emptyText: '{studentName} needs: {documents}. Upload them below.', // approved ending (STU-Q-005)
    emptyTextReadOnly: 'The admissions office has not added any documents.',
    uploaded: '{document} uploaded. The admissions office will review it.', // Figma
    uploadDropped:
      '{fileName} didn’t upload: the connection dropped at {percent}%. Check your connection and choose the file again.', // Figma
    openFailed: 'Couldn’t open {fileName}. Check your connection and try again.',
    noMatch: 'No documents match “{search}”', // Figma
    noMatchText: 'Try the name of a document or a file, or clear the search.',
    deleteTitle: 'Delete {document} of {studentName}?',
    deleteText: '{fileName} will be removed from {studentName}’s file. This can’t be undone.',
    deleted: '{document} deleted from {studentName}’s file.', // Figma
    deleteFailed: 'Couldn’t delete {fileName}. Check your connection and try again.', // Figma
  },
};
