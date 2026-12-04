// Messages of the fields a parent or guardian has everywhere: registration (students module) and the
// parent screens (parents module). Owner: students module. Schemas: ../schemas/parentFields.schema.js.
// "Figma" = the words of a frame; "stage 4" = approved with the students contract on 2026-12-04.
export const parentFieldMessages = {
  fullName: {
    required: 'Enter the parent’s full name, as on their ID proof', // Figma AD-PAR-02
    max: 'Full name must be at most 100 characters', // stage 4
    invalid: 'Full name contains characters that can’t be used in a name', // stage 4 (STU-BR-91)
  },
  mobile: {
    required: 'Enter a 10-digit mobile number', // Figma AD-PAR-02, without the parent app (R1-Q8)
    invalid: 'Enter a 10-digit mobile number',
    start: 'A mobile number starts with 6, 7, 8 or 9', // stage 4
    // STU-BR-23, approved in STU-Q-005; filled by the service
    inUse: 'Already used by parent {parentName}. Link the student to this parent instead',
  },
  email: {
    invalid: 'Enter a valid email address', // as in auth
    max: 'Email must be at most 254 characters',
  },
  occupation: { max: 'Occupation must be at most 100 characters' }, // stage 4
  address: {
    required: 'Enter the address', // stage 4 (STU-BR-13, 84)
    max: 'Address must be at most 300 characters', // stage 4
  },
  relationship: { required: 'Choose how this person is related to the student' }, // stage 4
};
