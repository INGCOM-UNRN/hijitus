def sumar(a, b):
    return a + b

def restar(a, b):
    return a - b

def multiplicar(a, b):
    return a * b

def dividir(a, b):
    if b == 0:
        print("No se puede dividir por cero")
        return None
    return a / b

def main():
    a = float(input("Primer número: "))
    op = input("Operación (+ - * /): ")
    b = float(input("Segundo número: "))
    if op == "+":
        resultado = sumar(a, b)
    elif op == "-":
        resultado = restar(a, b)
    elif op == "*":
        resultado = multiplicar(a, b)
    elif op == "/":
        resultado = dividir(a, b)
    else:
        resultado = None
        print("Operación desconocida")
    print("Resultado:", resultado)

if __name__ == "__main__":
    main()
