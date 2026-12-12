export function validateEmployee(data: any) {
  const required = [
    "firstName",
    "lastName",
    "phone",
    "gender",
    "nationality",
    "address",
    "departmentId",
    "roleId",
    "stateId",
    "lgaId",
  ];

  for (const field of required) {
    if (!data[field]) {
      if (field === "lgaId") {
        throw new Error("Local Government Area (LGA) is required for every employee.");
      }
      throw new Error(`${field} is required.`);
    }
  }

  return true;
}