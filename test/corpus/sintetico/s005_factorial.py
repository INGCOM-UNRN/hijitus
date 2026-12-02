# Práctica 6 - factorial
# Programación I
def factorial(n):
  resultado = 1
  while n > 1:
    resultado *= n
    n -= 1
  return resultado


def main():
  numero = int(input("Ingresá un número: "))
  if numero < 0:
    print("No existe el factorial de un número negativo")
  else:
    print(numero, "! =", factorial(numero))


if __name__ == "__main__":
  main()
