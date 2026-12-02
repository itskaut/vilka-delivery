const orderFields = 'id restaurant address lines { id title price qty } total note status version courier history { status at }';
export const documents = {
  menu: 'query Menu($restaurant: ID!) { menu(restaurant: $restaurant) { id restaurant title price category size description photo badge } }',
  orders: `query Orders { orders { ${orderFields} } }`,
  create: `mutation Create($restaurant: ID!, $address: String!, $items: [Item!]!, $key: ID!, $note: String) { create(restaurant: $restaurant, address: $address, items: $items, key: $key, note: $note) { ${orderFields} } }`,
  advance: `mutation Advance($id: ID!, $version: Int!, $status: Status!) { advance(id: $id, version: $version, status: $status) { ${orderFields} } }`
};
