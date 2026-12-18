// Actors prepare the entire kit together. The production packer uses these
// same groups to avoid downloading unrelated bricks. The smaller accessory
// groups keep a single editable hair or cape cheaper than its old pack too.
export const minifigureMouldGroups = [
  ['3626c', '973', '3815b', '3816c', '3817c', '3818', '3819', '3820'],
  ['21269', '64807'],
  ['95225'],
  ['50231c01'],
] as const

export const minifigureMouldPartNumbers = minifigureMouldGroups.flat()
