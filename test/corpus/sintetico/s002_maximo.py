# Ejercicio 2: Máximo y mínimo de una lista

def posicion_del_maximo(datos):
  pos = 0
  for i in range(1, len(datos)):
    if datos[i] > datos[pos]:
      pos = i
  return pos


def main():
  datos = [27, 80, 11, 37, 10, 8, 80, 18]


  p = posicion_del_maximo(datos)
  print(f'El máximo es {datos[p]} y está en la posición {p}')


if __name__ == '__main__':
  main()
