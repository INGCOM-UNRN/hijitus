# [borrador] x = 0
# [borrador] for i in range(3):
# [borrador]     print(i)
a = float(input('Lado a: '))
b = float(input('Lado b: '))
c = int(input('Lado c: '))
if a + b <= c or a + c <= b or b + c <= a:
  print('No forman un triángulo')
elif a == b and b == c:
  print('Equilátero')
elif a == b or b == c or a == c:
  print('Isósceles')
else:
  print('Escaleno')
